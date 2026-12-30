// The Mac app: the control room in its own window. Opening it starts the server, quitting it stops the server.
#if __has_include(<Cocoa/Cocoa.h>) && !defined(NO_COCOA)
#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>
#else
#import "cocoa-lite.h"
#endif
#include "run.h"

static NSString *const Control = @"http://localhost:8081";

@interface App : NSObject { NSWindow *window; WKWebView *room; NSImageView *icon; NSTextField *title, *detail; NSString *home, *log; BOOL quitting, started, busy, shown; }
@end

@implementation App
- (NSTextField *)words:(NSRect)r size:(CGFloat)s bold:(BOOL)b {
  NSTextField *t = [[NSTextField alloc] initWithFrame:r]; [t setBezeled:NO]; [t setDrawsBackground:NO]; [t setEditable:NO]; [t setSelectable:!b]; [t setAlignment:NSTextAlignmentCenter]; [t setAutoresizingMask:45];
  [t setFont:b ? [NSFont boldSystemFontOfSize:s] : [NSFont systemFontOfSize:s]]; if (!b) [t setTextColor:[NSColor secondaryLabelColor]];
  [[window contentView] addSubview:t]; return t;
}
// Until the control room is up, or if the server stops, the window says what is going on instead.
- (void)say:(NSString *)a then:(NSString *)b { shown = NO; [room setHidden:YES]; [title setStringValue:a]; [detail setStringValue:b]; }
- (void)room { if (shown) return; shown = YES; [room loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:Control]]]; [room setHidden:NO]; [window makeFirstResponder:room]; }

- (void)build {
  window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0, 0, 1280, 820) styleMask:15 backing:2 defer:NO];   // title, close, minimise, resize
  [window setTitle:@"Rabbit Ears"]; [window setReleasedWhenClosed:NO]; [window setContentMinSize:NSMakeSize(760, 520)]; [window setAppearance:[NSAppearance appearanceNamed:@"NSAppearanceNameDarkAqua"]];
  [window setBackgroundColor:[NSColor colorWithSRGBRed:0.09 green:0.098 blue:0.11 alpha:1]]; [window center]; [window setFrameAutosaveName:@"Control room"];
  NSRect all = [[window contentView] bounds]; CGFloat x = all.size.width / 2, y = all.size.height / 2;
  icon = [[NSImageView alloc] initWithFrame:NSMakeRect(x - 48, y + 30, 96, 96)]; [icon setImage:[NSApp applicationIconImage]]; [icon setAutoresizingMask:45]; [[window contentView] addSubview:icon];
  title = [self words:NSMakeRect(x - 300, y - 20, 600, 30) size:20 bold:YES]; detail = [self words:NSMakeRect(x - 300, y - 130, 600, 100) size:13 bold:NO];
  room = [[WKWebView alloc] initWithFrame:all]; [room setAutoresizingMask:18]; [room setUIDelegate:(id)self]; [room setNavigationDelegate:(id)self]; [[window contentView] addSubview:room];
  [self say:@"Starting" then:@"The first time can take a moment."];
}
- (void)menu {
  NSMenu *bar = [[NSMenu alloc] initWithTitle:@""], *am = [[NSMenu alloc] initWithTitle:@"Rabbit Ears"], *em = [[NSMenu alloc] initWithTitle:@"Edit"], *wm = [[NSMenu alloc] initWithTitle:@"Window"];
  [[bar addItemWithTitle:@"" action:NULL keyEquivalent:@""] setSubmenu:am]; [[bar addItemWithTitle:@"Edit" action:NULL keyEquivalent:@""] setSubmenu:em]; [[bar addItemWithTitle:@"Window" action:NULL keyEquivalent:@""] setSubmenu:wm];
  [am addItemWithTitle:@"About Rabbit Ears" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
  [am addItemWithTitle:@"Hide Rabbit Ears" action:@selector(hide:) keyEquivalent:@"h"]; [am addItemWithTitle:@"Quit Rabbit Ears" action:@selector(terminate:) keyEquivalent:@"q"];
  [em addItemWithTitle:@"Undo" action:@selector(undo:) keyEquivalent:@"z"]; [em addItemWithTitle:@"Redo" action:@selector(redo:) keyEquivalent:@"Z"];
  [em addItemWithTitle:@"Cut" action:@selector(cut:) keyEquivalent:@"x"]; [em addItemWithTitle:@"Copy" action:@selector(copy:) keyEquivalent:@"c"]; [em addItemWithTitle:@"Paste" action:@selector(paste:) keyEquivalent:@"v"]; [em addItemWithTitle:@"Select All" action:@selector(selectAll:) keyEquivalent:@"a"];
  [wm addItemWithTitle:@"Close" action:@selector(performClose:) keyEquivalent:@"w"]; [wm addItemWithTitle:@"Minimize" action:@selector(performMiniaturize:) keyEquivalent:@"m"]; [wm addItemWithTitle:@"Full Screen" action:@selector(toggleFullScreen:) keyEquivalent:@"f"];
  [[wm addItemWithTitle:@"Control room" action:@selector(openControl:) keyEquivalent:@"0"] setTarget:self]; [[wm addItemWithTitle:@"Reload" action:@selector(reload:) keyEquivalent:@"r"] setTarget:self];
  [NSApp setMainMenu:bar];
}

- (void)applicationDidFinishLaunching:(id)n {
  signal(SIGPIPE, SIG_IGN); [self menu]; [self build]; [window makeKeyAndOrderFront:nil]; [NSApp activateIgnoringOtherApps:YES];
  if ([[[NSBundle mainBundle] bundlePath] hasPrefix:@"/Volumes/"]) {
    NSAlert *a = [[NSAlert alloc] init]; [a setMessageText:@"Move Rabbit Ears to Applications first"]; [a setInformativeText:@"Drag it onto the Applications folder, then open it from there."]; [a runModal];
    [NSApp terminate:nil]; return;
  }
  home = [[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Application Support/Rabbit Ears App"] retain]; log = [[NSHomeDirectory() stringByAppendingPathComponent:@"Library/Logs/Rabbit Ears.log"] retain];
  [self tick:nil]; [NSTimer scheduledTimerWithTimeInterval:1.5 target:self selector:@selector(tick:) userInfo:nil repeats:YES];
}
- (void)tick:(id)t { if (busy || quitting) return; busy = YES; [self performSelectorInBackground:@selector(look) withObject:nil]; }
- (void)look {
  @autoreleasepool {
    NSData *d = [NSData dataWithContentsOfURL:[NSURL URLWithString:[Control stringByAppendingString:@"/api/state"]] options:2 error:NULL];   // 2: never from a cache
    id j = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:NULL] : nil;
    [self performSelectorOnMainThread:@selector(show:) withObject:[j isKindOfClass:[NSDictionary class]] ? j : nil waitUntilDone:YES];
  }
}
- (void)show:(NSDictionary *)j {
  busy = NO; if (quitting) return;
  if ([[j valueForKeyPath:@"server.address"] isKindOfClass:[NSString class]]) { started = YES; [self room];
  } else if (!started) {                                 // nothing is running yet, not even a copy started from Terminal
    started = YES; const char *bad = start_server([[[NSBundle mainBundle] resourcePath] fileSystemRepresentation], [home fileSystemRepresentation], [log fileSystemRepresentation]);
    if (bad) [self say:@"Rabbit Ears could not start" then:[NSString stringWithUTF8String:bad]];
  } else if (server && !alive()) {
    NSString *text = [NSString stringWithContentsOfFile:log encoding:4 error:NULL]; NSArray *lines = [text componentsSeparatedByString:@"\n"]; NSString *why = nil;
    for (NSUInteger i = 0; !why && i < [lines count]; i++) if ([[lines objectAtIndex:i] hasPrefix:@"Error: "]) why = [[lines objectAtIndex:i] substringFromIndex:7];
    [self say:@"The server stopped" then:[(why ? [why stringByAppendingString:@"\n\n"] : @"") stringByAppendingString:@"Quit Rabbit Ears and open it again. The full story is in Library/Logs/Rabbit Ears.log."]];
  }                                                      // restarting after an update: the control room says so itself
}

- (void)openControl:(id)s { [window makeKeyAndOrderFront:nil]; }
- (void)reload:(id)s { if (shown) { shown = NO; [self room]; } }

// ---- what the control room asks of its window
- (WKWebView *)webView:(WKWebView *)w createWebViewWithConfiguration:(id)c forNavigationAction:(WKNavigationAction *)a windowFeatures:(id)f {   // the guide and local website open in the browser
  NSURL *u = [[a request] URL]; if ([[u scheme] isEqual:@"http"] || [[u scheme] isEqual:@"https"]) [[NSWorkspace sharedWorkspace] openURL:u]; return nil;
}
- (void)webView:(WKWebView *)w runOpenPanelWithParameters:(WKOpenPanelParameters *)p initiatedByFrame:(id)f completionHandler:(void (^)(NSArray *))done {
  NSOpenPanel *o = [NSOpenPanel openPanel]; [o setCanChooseFiles:YES]; [o setCanChooseDirectories:NO]; [o setAllowsMultipleSelection:[p allowsMultipleSelection]];
  done([o runModal] == 1 ? [o URLs] : nil);
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)w { [self reload:nil]; }
- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(id)n withError:(NSError *)e { shown = NO; }   // tried again on the next look
// Closing the window leaves the channels on air. The Dock icon brings it back.
- (BOOL)applicationShouldHandleReopen:(id)s hasVisibleWindows:(BOOL)f { [window makeKeyAndOrderFront:nil]; return YES; }
- (void)applicationWillTerminate:(id)n { quitting = YES; [self say:@"Stopping" then:@""]; stop_server(); }
@end

int main(void) {
  @autoreleasepool { [NSApplication sharedApplication]; [NSApp setDelegate:[[App alloc] init]]; [NSApp setActivationPolicy:0]; [NSApp run]; }
  return 0;
}
