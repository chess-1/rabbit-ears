// The Mac app: a small window around the server. Opening it starts the server, quitting it stops the server.
import Cocoa

let control = URL(string: "http://localhost:8081")!

func version(_ folder: URL) -> [Int] {
  guard let d = try? Data(contentsOf: folder.appendingPathComponent("package.json")),
        let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let v = j["version"] as? String else { return [] }
  return v.split(separator: ".").compactMap { Int($0) }
}

final class App: NSObject, NSApplicationDelegate {
  let files = FileManager.default
  var window: NSWindow!, title = NSTextField(labelWithString: "Starting"), detail = NSTextField(wrappingLabelWithString: ""), open: NSButton!, copy: NSButton!
  var server: Process?, input = Pipe(), address = "", seen = false, quitting = false, timer: Timer?
  lazy var home = files.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Rabbit Ears App")
  lazy var code = home.appendingPathComponent("server")
  lazy var log = files.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("Logs/Rabbit Ears.log")

  func applicationDidFinishLaunching(_ n: Notification) {
    menu(); build(); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    if Bundle.main.bundlePath.hasPrefix("/Volumes/") {
      let a = NSAlert(); a.messageText = "Move Rabbit Ears to Applications first"; a.informativeText = "Drag it onto the Applications folder, then open it from there."; a.runModal()
      quitting = true; NSApp.terminate(nil); return
    }
    look { running in                                  // a copy started from Terminal, say
      if !running { self.start() }
      self.timer = Timer.scheduledTimer(withTimeInterval: 1.5, repeats: true) { _ in self.look { _ in } }
    }
  }

  // ---- the server
  func start() {
    do {
      let bundled = Bundle.main.resourceURL!.appendingPathComponent("server"), here = version(code), new = version(bundled)
      try files.createDirectory(at: home, withIntermediateDirectories: true)
      // It runs from a copy, so that Check for updates can replace it without touching the app itself.
      if here.count != 3 || here.lexicographicallyPrecedes(new) {
        let fresh = home.appendingPathComponent("server.fresh"); try? files.removeItem(at: fresh)
        let cp = Process(); cp.executableURL = URL(fileURLWithPath: "/bin/cp"); cp.arguments = ["-RX", bundled.path, fresh.path]; try cp.run(); cp.waitUntilExit()
        guard cp.terminationStatus == 0 else { throw NSError(domain: "copy", code: 1) }
        try? files.removeItem(at: code); try files.moveItem(at: fresh, to: code)
      }
      try? files.createDirectory(at: log.deletingLastPathComponent(), withIntermediateDirectories: true)
      files.createFile(atPath: log.path, contents: nil); let out = try FileHandle(forWritingTo: log)
      let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/bash"); p.arguments = [code.appendingPathComponent("start.sh").path]; p.currentDirectoryURL = home
      var env = ProcessInfo.processInfo.environment
      env["PATH"] = Bundle.main.resourceURL!.appendingPathComponent("runtime/bin").path + ":/usr/bin:/bin:/usr/sbin:/sbin"
      env["RABBIT_EARS_APP"] = "1"; p.environment = env
      p.standardInput = input; p.standardOutput = out; p.standardError = out       // when the input closes, the server stops
      p.terminationHandler = { _ in DispatchQueue.main.async { self.stopped() } }
      try p.run(); server = p
    } catch { say("Rabbit Ears could not start", error.localizedDescription) }
  }
  func stopped() {
    server = nil; if quitting { return }
    let text = (try? String(contentsOf: log, encoding: .utf8)) ?? "", last = text.split(separator: "\n").suffix(4).joined(separator: "\n")
    open.isEnabled = false; copy.isEnabled = false; say("The server stopped", last.isEmpty ? "Quit Rabbit Ears and open it again." : last)
  }
  func look(_ done: @escaping (Bool) -> Void) {
    var r = URLRequest(url: control.appendingPathComponent("api/state")); r.timeoutInterval = 2; r.cachePolicy = .reloadIgnoringLocalCacheData
    URLSession.shared.dataTask(with: r) { d, _, _ in
      let j = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }, s = j?["server"] as? [String: Any], tabs = j?["tabs"] as? [[String: Any]]
      DispatchQueue.main.async {
        guard let s = s, let tabs = tabs, let a = s["address"] as? String else { if self.seen && self.server != nil && !self.quitting { self.say("Restarting", "This takes a few seconds.") }; return done(false) }
        self.seen = true; self.address = a; self.open.isEnabled = true; self.copy.isEnabled = true
        let on = tabs.filter { $0["status"] as? String != "off" }.count
        self.say(on == 0 ? "Ready" : on == 1 ? "1 channel on air" : "\(on) channels on air", "Watch on any device on your Wi-Fi:\n\(a)"); done(true)
      }
    }.resume()
  }

  // ---- the window
  func say(_ t: String, _ d: String) { title.stringValue = t; detail.stringValue = d }
  func build() {
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 210), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
    window.title = "Rabbit Ears"; window.isReleasedWhenClosed = false; window.center()
    let icon = NSImageView(image: NSApp.applicationIconImage); icon.widthAnchor.constraint(equalToConstant: 84).isActive = true; icon.heightAnchor.constraint(equalToConstant: 84).isActive = true
    title.font = .systemFont(ofSize: 20, weight: .semibold); detail.font = .systemFont(ofSize: 13); detail.textColor = .secondaryLabelColor; detail.isSelectable = true; detail.preferredMaxLayoutWidth = 300
    detail.stringValue = "The first time can take a moment."
    open = NSButton(title: "Open control room", target: self, action: #selector(openControl)); open.keyEquivalent = "\r"; open.isEnabled = false
    copy = NSButton(title: "Copy watch address", target: self, action: #selector(copyAddress)); copy.isEnabled = false
    let words = NSStackView(views: [title, detail]); words.orientation = .vertical; words.alignment = .leading; words.spacing = 6
    let top = NSStackView(views: [icon, words]); top.spacing = 18; top.alignment = .top
    let keys = NSStackView(views: [open, copy]); keys.spacing = 10
    let all = NSStackView(views: [top, keys]); all.orientation = .vertical; all.alignment = .leading; all.spacing = 20; all.edgeInsets = NSEdgeInsets(top: 24, left: 24, bottom: 24, right: 24)
    window.contentView = all
  }
  func menu() {
    let bar = NSMenu(), a = NSMenuItem(), w = NSMenuItem(), am = NSMenu(), wm = NSMenu(title: "Window"); bar.addItem(a); bar.addItem(w); a.submenu = am; w.submenu = wm
    am.addItem(withTitle: "About Rabbit Ears", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""); am.addItem(.separator())
    am.addItem(withTitle: "Hide Rabbit Ears", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h"); am.addItem(withTitle: "Quit Rabbit Ears", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    wm.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w"); let c = wm.addItem(withTitle: "Open control room", action: #selector(openControl), keyEquivalent: "o"); c.target = self
    NSApp.mainMenu = bar
  }
  @objc func openControl() { NSWorkspace.shared.open(control) }
  @objc func copyAddress() { NSPasteboard.general.clearContents(); NSPasteboard.general.setString(address, forType: .string); copy.title = "Copied"; DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { self.copy.title = "Copy watch address" } }
  // Closing the window leaves the channels on air. The Dock icon brings it back.
  func applicationShouldHandleReopen(_ s: NSApplication, hasVisibleWindows f: Bool) -> Bool { window.makeKeyAndOrderFront(nil); return true }
  func applicationShouldTerminate(_ s: NSApplication) -> NSApplication.TerminateReply {
    guard let p = server, p.isRunning else { return .terminateNow }
    quitting = true; timer?.invalidate(); say("Stopping", ""); try? input.fileHandleForWriting.close()
    DispatchQueue.global().async {
      for _ in 0..<50 where p.isRunning { usleep(100_000) }
      if p.isRunning { let k = Process(); k.executableURL = URL(fileURLWithPath: "/usr/bin/pkill"); k.arguments = ["-TERM", "-P", String(p.processIdentifier)]; try? k.run(); k.waitUntilExit(); usleep(500_000); if p.isRunning { p.terminate() } }
      DispatchQueue.main.async { NSApp.reply(toApplicationShouldTerminate: true) }
    }
    return .terminateLater
  }
}
let app = NSApplication.shared, delegate = App()
app.delegate = delegate; app.setActivationPolicy(.regular); app.run()
