#!/bin/bash
# Watches from outside with Apple's own player, the way the iPhone app does, over a connection as shaky as a phone's, and counts how long the picture stands still.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; cd "$root"; mkdir -p /tmp/player
# the engine people have: the one inside the Mac download
curl -fsSL -o /tmp/player/r.dmg https://github.com/chess-1/rabbit-ears/releases/latest/download/$([ "$(uname -m)" = arm64 ] && echo Rabbit-Ears || echo Rabbit-Ears-Intel).dmg; hdiutil attach -quiet -nobrowse -mountpoint /tmp/player/dmg /tmp/player/r.dmg
mkdir -p /tmp/player/bin; for f in $(find -E /tmp/player/dmg -type f -name 'ffmpeg*' -perm +111 | tr ' ' '?'); do cp "$f" /tmp/player/bin/ffmpeg; "/tmp/player/bin/ffmpeg" -version >/dev/null 2>&1 && break; done
export PATH="/tmp/player/bin:$PATH" FFMPEG=/tmp/player/bin/ffmpeg; ffmpeg -version | head -1
cat > /tmp/player/play.swift <<'S'
import AVFoundation
let item = AVPlayerItem(asset: AVURLAsset(url: URL(string: CommandLine.arguments[1])!)), player = AVPlayer(playerItem: item), secs = Int(CommandLine.arguments[2])!
player.isMuted = true; player.play(); let t0 = Date(); var last = -1.0, still = 0, first = 0.0, line = "", stops = 0, moving = false
Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
    let t = player.currentTime().seconds, gone = Date().timeIntervalSince(t0), ahead = (item.loadedTimeRanges.last?.timeRangeValue).map { $0.end.seconds - t } ?? 0
    if t.isFinite, t > last, last >= 0 { if first == 0 { first = gone }; moving = true; line += "|" } else if first > 0 { still += 1; if moving { stops += 1 }; moving = false; line += "." } else { line += "_" }
    last = t.isFinite ? t : last
    if Int(gone * 2) % 10 == 0 { line += String(format: " %.0fs ahead %.1f ", gone, ahead) }
    if item.status == .failed { print("FAILED", item.error as Any); exit(2) }
    if gone > Double(secs) { print(line); for e in item.errorLog()?.events ?? [] { print("  player says:", e.errorStatusCode, e.errorComment ?? "", e.uri ?? "") }; if let a = item.accessLog()?.events.last { print("  stalls \(a.numberOfStalls), pieces \(a.numberOfMediaRequests), type \(a.playbackType ?? "?")") }; print(String(format: "first picture after %.1f s, stopped %d times, still for %.1f s of %d", first, stops, Double(still) / 2, secs)); exit(0) }
}
RunLoop.main.run()
S
swiftc -O -o /tmp/player/play /tmp/player/play.swift 2>/dev/null
# the go-between, like the one in the app, with a phone's connection: a wait on every request, a narrow road, and now and then nothing at all
cat > /tmp/player/road.js <<'J'
const https = require('https'), http = require('http'), fs = require('fs'), os = require('os'), { spawn, execFileSync } = require('child_process'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), [, , dir, name, SECS, VAR = ''] = process.argv, SLACK = (/t(\d)/.exec(VAR) || [])[1], HOME = /home/.test(VAR), B = 18900, d = fs.mkdtempSync(os.tmpdir() + '/road-');
fs.mkdirSync(d + '/v'); execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=24:d=200', '-f', 'lavfi', '-i', 'sine=300:d=200', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', d + '/v/one.mp4']);
const s = spawn('node', [dir + '/server.js'], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: B, CONTROL_PORT: B + 1, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1', PUBLIC_IP: '127.0.0.1', PICTURE: '720' }, stdio: ['ignore', 'ignore', 'inherit'] });
const act = async (type, more = {}) => (await fetch(`http://localhost:${B + 1}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) })).json();
const ask = (path, o = {}) => new Promise((ok, no) => { const r = https.request({ host: '127.0.0.1', port: B + 2, path, method: o.body ? 'POST' : 'GET', rejectUnauthorized: false, headers: { 'User-Agent': 'RabbitEars/1.0 (iPhone)', ...(o.cookie ? { cookie: o.cookie } : {}), ...(o.body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(o.body) } : {}) } }, (a) => { const b = []; a.on('data', (x) => b.push(x)); a.on('end', () => ok({ code: a.statusCode, h: a.headers, b: Buffer.concat(b) })); }); r.on('error', no); r.end(o.body); });
const near = async (u) => { const r = await fetch(`http://localhost:${B}${u}`); return { code: r.status, h: { 'content-type': r.headers.get('content-type') }, b: Buffer.from(await r.arrayBuffer()) }; };
(async () => {
  let bad = 1; try {
    let x; for (let i = 0; i < 100; i++) { await wait(300); try { x = await (await fetch(`http://localhost:${B + 1}/api/state`)).json(); if (x.videos.length) break; } catch {} } const ch = x.ch;
    await act('start', { ch }); await act('public', { ch, value: true }); await act('publicSet', { key: 'port', value: B + 2 }); await act('publicOn', { value: true }); await act('acctAdd', { name: 'Tom', user: 'tomb', word: 'harbor-violet-lamp-7', days: 0, devices: 2 });
    for (let i = 0; i < 80; i++) { await wait(250); try { if ((await ask('/api/up')).code === 200) break; } catch {} } const cookie = (await ask('/api/login', { body: JSON.stringify({ user: 'tomb', word: 'harbor-violet-lamp-7' }) })).h['set-cookie'][0].split(';')[0];
    let free = 0, t0 = Date.now(), log = []; const MBPS = 4, gap = () => { const t = (Date.now() - t0) / 1000 % 15; return t > 9 && t < 12 ? (12 - t) * 1000 : 0; };        // three seconds of nothing in every fifteen
    http.createServer(async (q, r) => { const a = await (HOME ? near(q.url) : ask(q.url, { cookie })).catch(() => null); if (!a) { r.writeHead(502); return r.end(); } const now = Date.now(), at = Math.max(now, free); if (/m3u8/.test(q.url)) { let t = a.b.toString(); if (/nostart/.test(VAR)) t = t.replace(/#EXT-X-START.*\n/, ''); if (SLACK) t = t.replace(/TARGETDURATION:\d+/, 'TARGETDURATION:' + SLACK); a.b = Buffer.from(t); } free = at + a.b.length * 8 / (MBPS * 1000); const nm = q.url.split('/').pop(), sec = ((now - t0) / 1000).toFixed(1); if (now - t0 < 16000) log.push(/m3u8/.test(nm) ? `${sec}:list ${(a.b.toString().match(/SEQUENCE:\d*(\d{3})/) || [])[1]}+${a.b.toString().split('#EXTINF').length - 1}` : `${sec}:${nm.slice(-6, -3)}${a.code === 200 ? '' : ' ' + a.code}`); await wait(HOME ? 5 : free - now + 180 + Math.random() * 120 + gap()); r.writeHead(a.code, { 'Content-Type': a.h['content-type'] || '', 'Content-Length': a.b.length, Connection: 'close' }); r.end(a.b); }).listen(B + 3, '127.0.0.1');
    await wait(4000); for (const go of ['resting channel', 'again right after']) { t0 = Date.now(); free = 0; const p = spawn('/tmp/player/play', [`http://127.0.0.1:${B + 3}/ch/${ch}/live.m3u8`, SECS], { stdio: 'inherit' }); console.log(`\n${name}, ${go}`); await new Promise((k) => p.on('exit', k)); console.log('  asked: ' + log.join(', ')); log.length = 0; await wait(1000); } bad = 0;
  } catch (e) { console.error(e); } finally { s.kill(); await wait(800); fs.rmSync(d, { recursive: true, force: true }); process.exit(bad); }
})();
J
(cd server && npm ci --omit=dev --silent)
git fetch -q --depth 1 origin tag v0.43.3; rm -rf /tmp/before; git worktree add -q -f /tmp/before v0.43.3; (cd /tmp/before/server && npm ci --omit=dev --silent)
one() { node /tmp/player/road.js "$1" "$2" 28 "${3:-}" || true; }
one /tmp/before/server "BEFORE, 0.43.3, slack 1"
one /tmp/before/server "BEFORE with slack 3" t3
one "$root/server" "NOW, slack 1" nostart
one "$root/server" "NOW, slack 2" nostart,t2
one "$root/server" "NOW, slack 3" nostart,t3
one "$root/server" "NOW, slack 4" nostart,t4
one /tmp/before/server "AT HOME BEFORE, slack 1" home
one "$root/server" "AT HOME, slack 2" home,t2
one "$root/server" "AT HOME, slack 3" home,t3
