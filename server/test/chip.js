'use strict';
// The Mac's video chip stops answering while someone watches: the processor has to take over, once, and the chip gets another turn later.
// There is no such chip here, so a stand-in plays its part: it works like one until told to hang.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18310, C = 18311, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-chip-')), real = execFileSync('sh', ['-c', 'command -v ffmpeg']).toString().trim();
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return (Date.now() - t) / 1000 || 0.01; await wait(100); } return 0; };
fs.writeFileSync(d + '/ffmpeg', `#!/usr/bin/env node
const fs = require('fs'), { spawn } = require('child_process'), a = process.argv.slice(2), i = a.indexOf('h264_videotoolbox');
if (a.includes('-encoders')) { console.log('h264_videotoolbox'); process.exit(0); }
if (i >= 0) { fs.appendFileSync('${d}/log', 'chip\\n'); if (fs.existsSync('${d}/hang')) { setInterval(() => {}, 1e6); return; } const r = a.indexOf('-realtime'); a.splice(r, 4); a[a.indexOf('h264_videotoolbox')] = 'libx264'; a.splice(a.indexOf('libx264') + 1, 0, '-preset', 'ultrafast', '-tune', 'zerolatency'); }
else if (a.includes('libx264')) fs.appendFileSync('${d}/log', 'processor\\n');
const p = spawn('${real}', a, { stdio: [0, 1, 2, 3].map((n) => { try { fs.fstatSync(n); return n; } catch { return 'ignore'; } }) }); fs.writeFileSync('${d}/pid-' + process.pid, ''); p.on('exit', (c) => process.exit(c === null ? 1 : c)); process.on('SIGTERM', () => p.kill('SIGKILL'));
if (i >= 0) setInterval(() => { if (fs.existsSync('${d}/hang')) p.kill('SIGSTOP'); }, 50);
`, { mode: 0o755 });
const made = () => { try { return fs.readFileSync(d + '/log', 'utf8').trim().split('\n'); } catch { return []; } };
(async () => {
  fs.mkdirSync(d + '/v'); execFileSync(real, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=240', '-f', 'lavfi', '-i', 'sine=440:d=240', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', d + '/v/one.mp4']);
  const said = []; const s = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, FFMPEG: d + '/ffmpeg', VIDEO_CHIP: '0', CHIP_REST: '25000', LINGER: '2000', NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'pipe'] }); s.stderr.on('data', (b) => said.push(String(b)));
  const state = async () => (await fetch(`http://localhost:${C}/api/state`)).json(), act = (type, more) => fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) });
  try {
    await until(async () => !!(await state()).ch, 10000); const ch = (await state()).ch; await act('space', { ch, key: 'on', value: false }); await until(async () => (await state()).videos.length, 9000); await act('start', { ch });
    const seq = async () => { const x = await (await fetch(`http://localhost:${W}/ch/${ch}/live.m3u8`)).text(); return { n: +/MEDIA-SEQUENCE:(\d+)/.exec(x)[1] + x.split('#EXTINF').length, x }; };
    let keep = setInterval(() => seq().catch(() => {}), 700);
    check('the chip makes the stream', await until(async () => (await seq()).n > 0 && made().join() === 'chip', 12000), made().join());
    await wait(3000); const a = await seq(), t0 = Date.now(); fs.writeFileSync(d + '/hang', ''); const t = await until(async () => (await seq()).n > a.n + 6, 25000), b = await seq();
    check('it hangs, and the processor takes over', t && made().join() === 'chip,processor', `${t} ${made()}`); console.log(`      six new seconds of stream after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    check('players are told a new piece begins', /DISCONTINUITY/.test(b.x)); await wait(6000); check('it does not hang again', made().length === 2 && said.join('').split('encoder hung').length === 2, made().join() + said.join(''));
    fs.rmSync(d + '/hang'); clearInterval(keep); await wait(22000); await until(async () => (await seq()).n > 0, 12000); check('later the chip gets another turn', await until(async () => made().at(-1) === 'chip', 5000), made().join());
  } finally { s.kill('SIGKILL'); try { execFileSync('pkill', ['-9', '-f', d]); } catch {} }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
