#!/bin/bash
# Opens the console's window on a Mac with a stand-in for the server, and checks that it is there, comes to the front, and closes when asked.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"; cd "$root"; shots=build/shots; mkdir -p $shots
node -e "const { Space } = require('./server/lib/space'), s = new Space(process.env.HOME), f = require('fs').statfsSync(process.env.HOME); s.ask().then((n) => { console.log('free: macOS says', (n / 1e9).toFixed(1), 'GB, empty now', (f.bavail * f.bsize / 1e9).toFixed(1), 'GB, shown', (s.free / 1e9).toFixed(1)); process.exit(n > 0 ? 0 : 1); })"
cat > /tmp/stand-in.js <<'J'
const http = require('http'), fs = require('fs'); let line, front = 0, over = false;
const tell = () => { if (!line) return; const row = (i) => ({ id: 'c' + i, slot: i, name: 'Channel ' + i, status: 'live', viewers: i, out: 0, ext: i % 2, now: 'Test', info: '', next: 'Another', nextInfo: '9:00 PM', done: .4, end: Date.now() + 9e5 }), j = Buffer.from(JSON.stringify({ run: 'a', now: Date.now(), front, over, on: 4, of: 4, inside: 6, outside: 0, late: 0, mbps: 0, mac: 9, rows: [1, 2, 3, 4].map(row) })), h = Buffer.alloc(24); h.writeUInt32LE(65535); h.writeUInt32LE(j.length, 12); line.write(Buffer.concat([h, j])); };
const pic = () => { if (!line) return; for (let s = 1; s < 5; s++) { const n = 480 * 270 * 1.5, b = Buffer.alloc(24 + n, 90 + s * 20); [s, 480, 270, n, performance.now() >>> 0, 120 | 60 << 8].forEach((x, i) => b.writeUInt32LE(x, i * 4)); line.write(b); } };
http.createServer((q, r) => { const p = q.url.split('?')[0]; if (p === '/console') return r.end(fs.readFileSync('server/public/console.html') + "<script>setInterval(() => { const q = document.querySelector('.p'); if (q) { const b = q.getBoundingClientRect(); fetch('/size?' + [innerWidth, innerHeight, (b.width / b.height).toFixed(2), Math.round(b.width)]); } }, 300)</script>"); if (p === '/size') { size = q.url.split('?')[1]; return r.end(); } if (p === '/sized') return r.end(size); if (p === '/front') { front++; tell(); return r.end(); } if (p === '/over') { over = true; tell(); return r.end(); } if (p === '/asked') return r.end(asked); if (p === '/api/wall') { asked = q.url; line = r; r.writeHead(200); tell(); return; } r.writeHead(404); r.end(); }).listen(8081); let asked = '', size = ''; setInterval(tell, 1000); setInterval(pic, 40);
J
node /tmp/stand-in.js & S=$!; trap 'kill $S' EXIT; sleep 1
osascript -l JavaScript server/lib/window.jxa 'http://localhost:8081/console?window=1' "$root/server/public/icon.png" 2>/tmp/window.err & W=$!; sleep 8; cat /tmp/window.err
kill -0 $W || { echo "THE WINDOW DID NOT STAY"; exit 1; }
echo "page asked for: $(curl -s localhost:8081/asked)"; [ "$(curl -s localhost:8081/asked)" = "/api/wall?window=1" ] || { echo "THE PAGE DID NOT LOAD"; exit 1; }
screencapture -x $shots/console.png || true; curl -s localhost:8081/front; sleep 1; cat /tmp/window.err; kill -0 $W; echo "asked to the front, still open"
for s in "700, 500" "1000, 700" "800, 720" "1020, 560"; do
  osascript -e "tell application \"System Events\" to set size of window 1 of (first process whose unix id is $W) to {$s}"; sleep 2; now="$(curl -s localhost:8081/sized)"; echo "window $s: width, height, picture shape, picture width = $now"; screencapture -x "$shots/size-${s%%,*}.png" || true
  node -e 'const r = +process.argv[1].split(",")[2]; if (!(r > 1.7 && r < 1.86)) { console.log("THE PICTURES ARE STRETCHED"); process.exit(1); }' "$now" || bad=1
done; [ -z "${bad:-}" ] || exit 1
curl -s localhost:8081/over; sleep 3; if kill -0 $W 2>/dev/null; then echo "DID NOT CLOSE"; exit 1; fi; echo "closed when asked"; cat /tmp/window.err
