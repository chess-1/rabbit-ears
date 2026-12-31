'use strict';
// The readings behind the graphs on Home: they come in, they are sensible, they survive a restart, and viewers can't get at them
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-')), W = 18890, C = 18891, wait = (m) => new Promise((r) => setTimeout(r, m)); let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + n, ok ? '' : more); if (!ok) bad++; };
const start = async () => { const s = spawn('node', [path.join(__dirname, '../server.js')], { env: { ...process.env, HEALTH_EVERY: '400', PUBLIC_IP: '203.0.113.9', NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: dir + '/d', RABBIT_EARS_VIDEOS: dir + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: 'ignore' }); await wait(6000); return s; };
const get = async (p, port = C) => { const r = await fetch(`http://localhost:${port}${p}`); return { code: r.status, j: await r.json().catch(() => null) }; };
(async () => {
  fs.mkdirSync(dir + '/d', { recursive: true }); fs.mkdirSync(dir + '/v'); const old = Date.now() - 5 * 3600e3; fs.writeFileSync(dir + '/d/health.json', JSON.stringify([[old - 30 * 3600e3, 1, 1, 1, 1], [old, 40, 20, 500, 3], [old + 1, 60, 30, 700, 4], 'junk']));
  let s = await start(); let a = await get('/api/health?hours=1'), p = a.j.points.at(-1);
  check('readings come in', a.j.points.length > 0 && p.length === 5); check('they are sensible', p[1] >= 0 && p[1] <= 100 && p[2] >= 0 && p[2] <= 100 && p[3] > 20 && p[3] < 20000 && p[4] >= 0, JSON.stringify(p));
  a = await get('/api/health?hours=24'); check('a day puts them together, and older ones go', JSON.stringify(a.j.points[0].slice(1)) === '[50,25,600,7]', JSON.stringify(a.j.points[0]));
  a = await get('/api/state?ch=home'); check('Home has the public address', a.j.home.facts.some((f) => f.id === 'ip' && f.name === '203.0.113.9')); a = await get('/api/health', W); check('viewers can\'t read them', a.code === 404, a.code);
  s.kill('SIGTERM'); await wait(1500); check('kept when it closes', JSON.parse(fs.readFileSync(dir + '/d/health.json')).length > 4); s = await start(); a = await get('/api/health?hours=24'); check('and there after a restart', a.j.points[0][3] === 600); s.kill('SIGTERM'); await wait(800);
  fs.rmSync(dir, { recursive: true, force: true }); console.log(bad ? `${bad} failed` : 'All passed'); process.exit(bad ? 1 : 0);
})();
