'use strict';
// How fast can raw pictures travel from one ffmpeg, through this server, to another? Different ways, timed on this computer.
// node tools/speed.js [height] [channels] [seconds]
const { spawn, execFileSync } = require('child_process'), { Worker, isMainThread, parentPort, workerData } = require('worker_threads'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const FF = process.env.FFMPEG || 'ffmpeg', K = fs.constants;
// Each way: carries pictures as fast as they are due (30 a second) and calls each(frame) in between
function pass({ way, H, secs }, tell) {
  const W = H * 16 / 9, size = W * H * 1.5, src = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-re', '-stream_loop', '-1', '-i', path.join(os.tmpdir(), `speed-${H}.mp4`), '-t', String(secs), '-an', '-vf', 'format=yuv420p'], raw = ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', '30'];
  let n = 0; const kids = [], end = () => { tell(n); for (const k of kids) k.kill('SIGKILL'); }, kid = (a, o) => { const k = spawn(FF, a, o); kids.push(k); return k; }, sink = (i) => ['-hide_banner', '-loglevel', 'error', '-nostdin', '-probesize', '32', '-analyzeduration', '0', ...raw, '-i', i, '-f', 'null', '-'];
  if (way === 'pipes') {
    const a = kid([...src, '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'inherit'] }), b = kid(sink('pipe:0'), { stdio: ['pipe', 'ignore', 'inherit'] }); let part = Buffer.allocUnsafe(size), at = 0; b.stdin.on('error', () => {});
    a.stdout.on('data', (d) => { let o = 0; while (o < d.length) { const k = Math.min(d.length - o, size - at); d.copy(part, at, o, o + k); at += k; o += k; if (at === size) { n++; b.stdin.write(part); part = Buffer.allocUnsafe(size); at = 0; } } }); a.stdout.on('end', end);
  } else if (way === 'tcp') {
    const bufs = Array.from({ length: 6 }, () => Buffer.allocUnsafe(size)); let i = 0, at = 0, out = null, srv2;
    const srv = net.createServer(); srv.listen(0, '127.0.0.1', () => { srv2 = net.createServer((s) => { out = s; s.setNoDelay(true); s.on('error', () => {}); kid([...src, '-f', 'rawvideo', `tcp://127.0.0.1:${srv.address().port}`], { stdio: ['ignore', 'ignore', 'inherit'] }); srv2.close(); }); srv2.listen(0, '127.0.0.1', () => kid(sink(`tcp://127.0.0.1:${srv2.address().port}`), { stdio: ['ignore', 'ignore', 'inherit'] })); });
    // big reads, straight into the picture
    srv.on('connection', (s0) => { srv.close(); const s = s0; const chunk = Buffer.allocUnsafe(1 << 20); void chunk; s.on('data', (d) => { let o = 0; while (o < d.length) { const k = Math.min(d.length - o, size - at); d.copy(bufs[i], at, o, o + k); at += k; o += k; if (at === size) { n++; out.write(bufs[i]); i = (i + 1) % 6; at = 0; } } }); s.on('end', end); s.on('error', () => {}); });
  } else if (way === 'fifo') {
    // named pipes, with reads and writes that wait. Only for a thread of its own
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-')), f = path.join(dir, 'a'), g = path.join(dir, 'b'); execFileSync('mkfifo', ['-m', '600', f, g]);
    kid([...src, '-f', 'rawvideo', '-y', f], { stdio: ['ignore', 'ignore', 'inherit'] }); kid(sink(g), { stdio: ['ignore', 'ignore', 'inherit'] }); const r = fs.openSync(f, K.O_RDONLY), w = fs.openSync(g, K.O_WRONLY), b = Buffer.allocUnsafe(size);
    for (;;) { let at = 0; while (at < size) { const k = fs.readSync(r, b, at, size - at); if (!k) { fs.rmSync(dir, { recursive: true }); return end(); } at += k; } n++; let o = 0; while (o < size) o += fs.writeSync(w, b, o, size - o); }
  }
}
if (!isMainThread) { const { tell } = {}; void tell; pass(workerData, (n) => { parentPort.postMessage(n); }); }
else (async () => {
  const H = +process.argv[2] || 1080, many = +process.argv[3] || 2, secs = +process.argv[4] || 8, f = path.join(os.tmpdir(), `speed-${H}.mp4`); execFileSync(FF, ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${H * 16 / 9}x${H}:r=30:d=4`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]);
  console.log(`${os.cpus()[0].model}, ${os.cpus().length} cores, ${process.platform}, ${many} at ${H}p`);
  for (const [way, own] of [['pipes', false], ['tcp', false], ['pipes', true], ['tcp', true], ['fifo', true]]) {
    const cpu = process.cpuUsage(), elu = performance.eventLoopUtilization(), t = Date.now(); let lag = 0, last = performance.now(); const tick = setInterval(() => { const x = performance.now(); lag = Math.max(lag, x - last - 10); last = x; }, 10);
    const got = await Promise.all(Array.from({ length: many }, () => new Promise((ok) => { const o = { way, H, secs }; if (own) { const w = new Worker(__filename, { workerData: o }); w.once('message', (n) => { ok(n); w.terminate(); }); w.once('error', (e) => { console.error(e); ok(0); }); } else pass(o, ok); })));
    clearInterval(tick); const ms = Date.now() - t, u = process.cpuUsage(cpu), e = performance.eventLoopUtilization(elu); console.log(`${(way + (own ? ', own thread' : ', main thread')).padEnd(20)} ${got.map((x) => x + '/' + secs * 30).join(' ').padEnd(18)} processor ${((u.user + u.system) / 10 / ms).toFixed(0).padStart(4)}%   main thread busy ${(e.utilization * 100).toFixed(0).padStart(3)}%   longest wait ${lag.toFixed(0)} ms`);
  }
})();
