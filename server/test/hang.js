'use strict';
// What happens when one of the video programs hangs: the channel has to carry on by itself. Also a video whose sound ends early, a spatial channel between its videos, and your logo on every channel.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { Decoder } = require('../lib/decoder'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18210, C = 18211, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-hang-'));
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const state = async (ch = '') => (await fetch(`http://localhost:${C}/api/state?ch=${ch}`)).json(), act = async (type, more = {}) => (await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) })).json();
const pic = async (ch, of = 'program') => { const r = await fetch(`http://localhost:${C}/api/preview?ch=${ch}&of=${of}`); return r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null; };
const moving = async (ch) => { const a = await pic(ch); await wait(700); const b = await pic(ch); return !!a && !!b && !a.equals(b); };
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f().catch(() => false)) return (Date.now() - t) / 1000 || 0.01; await wait(200); } return 0; };
const programs = (word, not) => execFileSync('ps', ['-eo', 'pid,args']).toString().split('\n').filter((l) => /ffmpeg/.test(l) && l.includes(word) && !(not && l.includes(not))).map((l) => +l.trim().split(/\s+/)[0]);
const film = (f, t, sound = t) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=30:d=${t}`, '-f', 'lavfi', '-i', `sine=440:d=${sound}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]);
(async () => {
  fs.mkdirSync(d + '/v', { recursive: true }); film(d + '/v/one.mp4', 240); film(d + '/short sound.mp4', 60, 2);
  { const D = new Decoder({ input: ['-i', d + '/short sound.mp4'], w: 1280, h: 720, fps: 30, audio: true }); let n = 0, most = 0; for (let i = 0; i < 300; i++) { await wait(20); if (D.ready(6400)) { D.frame(); D.sound(6400); n++; } most = Math.max(most, D.frames.length); } D.stop(); check('a video with short sound does not fill the memory', most <= 130 && n > 200, `${most} pictures held, ${n} played`); }
  const log = []; const s = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'pipe'] }); s.stderr.on('data', (b) => log.push(String(b)));
  try {
    await until(async () => !!(await state()).ch, 10000); const one = (await state()).ch, q = await act('addChannel'), two = q.ch; fs.copyFileSync(d + '/v/one.mp4', d + '/v/Channel 2/a.mp4'); for (const c of [one, two]) await act('space', { ch: c, key: 'on', value: false }); for (const c of [one, two]) { await until(async () => (await state(c)).videos.length, 9000); await act('start', { ch: c }); }
    const keep = setInterval(() => { fetch(`http://localhost:${W}/ch/${one}/live.m3u8`).catch(() => {}); }, 1000);
    check('it plays', await until(() => moving(one), 9000));
    // the program that reads the video
    let p = programs('one.mp4'); p.forEach((x) => process.kill(x, 'SIGSTOP')); await wait(1500); check('a hung video stops the picture', p.length > 0 && !(await moving(one))); const was = (await state(one)).elapsed;
    let t = await until(() => moving(one), 15000); const now = await state(one); check('and it comes back by itself, at the same place', t && now.playing === 'one.mp4' && Math.abs(now.elapsed - was) < 5, `${t} s, ${was} to ${now.elapsed}`); console.log(`      back after ${t.toFixed(1)} s`);
    // the program that makes the stream
    const seq = async () => { const x = await (await fetch(`http://localhost:${W}/ch/${one}/live.m3u8`)).text(); return { n: +/MEDIA-SEQUENCE:(\d+)/.exec(x)[1] + x.split('#EXTINF').length, x }; };
    p = programs(`/${one}/live.m3u8`); p.forEach((x) => process.kill(x, 'SIGSTOP')); await wait(1500); const a = await seq(); t = await until(async () => (await seq()).n > a.n + 2, 20000); const b = await seq(); check('a hung stream comes back by itself', p.length === 1 && t, `${p.length} ${t}`); console.log(`      back after ${t.toFixed(1)} s`);
    check('and players are told a new piece begins, with the count going on', /DISCONTINUITY/.test(b.x) && b.n - a.n < 30, `${a.n} ${b.n}`); check('the picture is moving again', await until(() => moving(one), 5000)); clearInterval(keep);
    // clips on the preview
    await act('preview', { key: 'on', value: true }); await until(() => moving('preview'), 15000); await wait(1500); const c0 = JSON.stringify((await state('preview')).clips.now); p = [...programs('one.mp4'), ...programs('Channel 2/a.mp4')]; p.forEach((x) => process.kill(x, 'SIGSTOP')); const c1 = (await state('preview')).clips.now; await wait(5000); t = await until(() => moving('preview'), 15000); check('a frozen clip gives way to the next', p.length && t, c0 + JSON.stringify(c1));
    // logo on every channel
    const { Canvas, ready } = require('../lib/canvas'); await ready; const c = new Canvas(600, 200); c.clear(); c.rect('#ffd400', 0, 0, 600, 200); const im = c.surface.makeImageSnapshot(), png = Buffer.from(im.encodeToBytes());
    await fetch(`http://localhost:${C}/api/brand?ch=home`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: png }); await act('stop', { ch: two }); await act('start', { ch: two }); await until(() => moving(two), 9000);
    const yellow = async () => { const x = await pic(two), Y = x[12 * 320 + 25], U = x[57600 + 6 * 160 + 12]; return Y > 140 && U < 90; }, guide = async () => (await (await fetch(`http://localhost:${W}/api/guide`)).json()).channels.find((x) => x.id === two);
    check('no logo on a channel to begin with', !(await guide()).marked); await act('brandAlways', { ch: 'home', value: true }); check('the logo goes on every channel when asked', await until(async () => await yellow() && (await guide()).marked, 5000)); await act('brandAlways', { ch: 'home', value: false }); check('and off again', await until(async () => !(await yellow()) && !(await guide()).marked, 5000));
    // a spatial channel, waiting for its next video
    await act('plays', { ch: two, value: 'spatial' }); check('a spatial channel moves in the live view', await until(() => (async () => { const r = await fetch(`http://localhost:${C}/api/live?ch=${two}&of=program`), rd = r.body.getReader(); let n = 0, t0 = Date.now(); while (Date.now() - t0 < 2500) { const { value } = await rd.read(); n += value.length; } rd.cancel(); return n > 640 * 360 * 1.5 * 20; })(), 9000));
    film(d + '/v/Channel 2/a.mp4.tmp.mp4', 6); fs.renameSync(d + '/v/Channel 2/a.mp4.tmp.mp4', d + '/v/Channel 2/b.mp4'); await until(async () => (await state(two)).videos.length === 2, 12000); await act('space', { ch: two, key: 'minutes', value: 60 }); await act('space', { ch: two, key: 'on', value: true }); await act('play', { ch: two, name: 'b.mp4' }); check('it waits for the next start time', await until(async () => !!(await state(two)).upNext, 12000));
    const x1 = await until(async () => { const x = await pic(two); let white = 0; for (let y = 10; y < 26; y++) for (let i = 8; i < 60; i++) if (x[y * 320 + i] > 180) white++; return white > 40; }, 9000); check('and shows the Up next screen, not a still picture', x1);
  } finally { s.kill('SIGKILL'); try { execFileSync('pkill', ['-9', '-f', d]); } catch {} }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
