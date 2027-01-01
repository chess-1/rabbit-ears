'use strict';
// Metrics: who watched and which channels. First the counting by itself, then a real server with people at home, outside and in the control room.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process'), { Counts } = require('../lib/counts');
let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok   ' : 'FAIL ', n, ok ? '' : ' -> ' + JSON.stringify(x)); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 're-counts-')), file = path.join(dir, 'w.json'), names = new Map([['a', 'Movies'], ['b', 'Cartoons'], ['preview', 'Channel Previews']]);
const now = new Date(2026, 5, 17, 20, 0).getTime(), D = 864e5;
function watch(c, ch, dev, who, home, from, secs) { for (let s = 0; s <= secs; s += 4) c.seen(ch, dev, who, home, from + s * 1000); }
(async () => {
  let c = new Counts({ file, secret: 's' });
  watch(c, 'a', 'd1', 'p1', true, now, 40); check('40 seconds is not a view', !c.state(7, names, now).channels.length);
  watch(c, 'a', 'd1', 'p1', true, now + 200000, 600); let s = c.state(7, names, now); check('ten minutes is one view', s.channels.length === 1 && s.channels[0].views === 1 && Math.abs(s.channels[0].seconds - 600) < 5, s.channels); check('one person at home, none outside', s.points[6][1] === 1 && s.points[6][2] === 0, s.points[6]);
  watch(c, 'b', 'd2', 'p1', true, now, 120); watch(c, 'a', 'o1', 'p2', false, now, 120); watch(c, 'a', 'o2', 'p2', false, now, 120); s = c.state(7, names, now); check('the same person on two devices counts once', s.points[6][1] === 1 && s.points[6][2] === 1, s.points[6]); check('but each is a view', s.channels[0].id === 'a' && s.channels[0].views === 3, s.channels);
  check('days before counting started are empty, not zero', s.points[0][1] === null && s.points.length === 7);
  c = new Counts({ file: '', secret: 's' }); for (const k of [40, 9, 2, 1, 0]) watch(c, 'a', 'd1', 'p1', true, now - k * D, 120); watch(c, 'gone', 'd1', 'p1', true, now, 120);
  const m = c.state(30, names, now), w = c.state(90, names, now), h = c.state(180, names, now), y = c.state(365, names, now); check('30 days, 13 weeks, 26 weeks, 12 months', m.points.length === 30 && w.points.length === 13 && h.points.length === 26 && y.points.length === 12 && [m.by, w.by, h.by, y.by].join() === 'day,week,week,month');
  check('once a week', w.points[12][1] === 1 && w.points[11][1] === 1 && w.points[10][1] === 0, w.points.slice(-4)); check('once a month', y.points[11][1] === 1 && y.points[10][1] === 1 && y.points[9][1] === null, y.points.slice(-4)); check('views in each span', m.channels[0].views === 4 && w.channels[0].views === 5); check('a channel that is gone is left out', m.channels.length === 1);
  const t = new Counts({ file, secret: 's' }); watch(t, 'a', 'd1', '192.168.1.9 Safari', true, Date.now(), 120); t.save(); const raw = fs.readFileSync(file, 'utf8'); check('no address or name in the file', !/192|Safari/.test(raw)); check('only you can read it', (fs.statSync(file).mode & 0o777) === 0o600); check('read back', new Counts({ file, secret: 's' }).state(7, names).channels[0].views === 1);
  fs.writeFileSync(file, '{"days":{"2026-01-01":{"in":"x","ch":{"a":["q"]}},"__proto__":1}}'); let fine = true; try { new Counts({ file, secret: 's' }).state(365, names); } catch { fine = false; } check('a broken file does no harm', fine);

  // a real server
  const C = 18471, W = 18470, v = path.join(dir, 'v'); fs.mkdirSync(v); execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(v, 'one.mp4')]);
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', COUNT_AFTER: '2500', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: path.join(dir, 'data'), RABBIT_EARS_VIDEOS: v, SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    await wait(5000); const get = async (p, port = C, h = {}) => { const r = await fetch(`http://localhost:${port}${p}`, { headers: h }); return { code: r.status, j: await r.json().catch(() => null) }; }, act = (type, more) => fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) }).then(async (r) => ({ code: r.status, j: await r.json() }));
    const ch = (await get('/api/state')).j.ch; await act('start', { ch }); await wait(1500);
    for (let i = 0; i < 5; i++) { await fetch(`http://localhost:${C}/ch/${ch}/live.m3u8`).then((r) => r.text()); await wait(900); } let j = (await get('/api/metrics?days=7')).j; check('the control room is not counted', !j.channels.length && j.points[6][1] === null, j);
    for (let i = 0; i < 6; i++) { await fetch(`http://localhost:${W}/ch/${ch}/live.m3u8`, { headers: { 'User-Agent': 'TV one' } }).then((r) => r.text()); await fetch(`http://localhost:${W}/ch/${ch}/live.m3u8`, { headers: { 'User-Agent': 'TV two' } }).then((r) => r.text()); await wait(800); } j = (await get('/api/metrics?days=7')).j; check('two devices at home', j.channels[0] && j.channels[0].views === 2 && j.points[6][1] === 2 && j.points[6][2] === 0, j);
    check('viewers can\'t ask for it', (await get('/api/metrics?days=7', W)).code === 404); check('an odd span gives 30 days', (await get('/api/metrics?days=9999')).j.points.length === 30);
    const s2 = (await get('/api/state?ch=server')).j; check('the settings page has a state of its own', s2.ch === 'server' && s2.plays === 'server'); const a = await act('serverName', { ch: 'server', text: 'Den' }); check('and its buttons stay on it', a.code === 200 && a.j.ch === 'server' && a.j.server.name === 'Den'); check('a channel button needs a channel', (await act('stop', { ch: 'server' })).code === 400);
    await act('hide', { ch: 'home', value: true }); check('hidden names stay hidden', (await get('/api/metrics?days=7')).j.channels[0].name === 'Channel 1');
    srv.kill('SIGTERM'); await wait(1500); check('saved when it quits', /"ch":\{"/.test(fs.readFileSync(path.join(dir, 'data', 'watching.json'), 'utf8')));
  } finally { srv.kill('SIGKILL'); }
  fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? bad + ' failed' : 'All passed'); process.exit(bad ? 1 : 0);
})();
