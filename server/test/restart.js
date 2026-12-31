'use strict'; process.env.AWAKE = '1';
// After an update the server restarts. Every channel must carry on where it was, however long its list is.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), W = 18090, C = 18091, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-restart-')), v = d + '/v', wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const start = () => spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: v, SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'inherit'] });
const state = async () => (await fetch(`http://localhost:${C}/api/state`)).json(), until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await state().catch(() => null); if (s && f(s)) return s; await wait(100); } return null; };
(async () => {
  const mk = (f, t) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=30', '-t', t, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]);
  fs.mkdirSync(v); mk(d + '/short.mp4', 6); mk(v + '/zz long.mp4', 600); for (let i = 0; i < 60; i++) fs.linkSync(d + '/short.mp4', `${v}/${String(i).padStart(3, '0')} short.mp4`); for (const f of fs.readdirSync(v)) fs.utimesSync(v + '/' + f, 1, 1);
  let srv = start(); try {
    let s = await until((x) => x.videos.length === 61, 60000); check('a long list is read', !!s);
    const again = async (resume) => { srv.kill('SIGTERM'); await wait(1500); const f = d + '/data/settings.json', o = JSON.parse(fs.readFileSync(f)); o.resume = { [o.channels[0].id]: { on: true, ...resume } }; fs.writeFileSync(f, JSON.stringify(o)); srv = start(); return until((x) => x.status === 'live' && (x.playing || x.upNext), 30000); };
    s = await again({ name: 'zz long.mp4', wait: false, at: 100 }); check('the last video in it carries on after a restart', !!s && s.playing === 'zz long.mp4' && s.elapsed >= 99 && s.elapsed < 115, s && s.playing + ' ' + s.elapsed);
    await wait(9000); s = await state(); check('and is still on later', s.playing === 'zz long.mp4' && !s.upNext, s.playing);
    s = await again({ name: '058 short.mp4', wait: true, at: 0 }); check('a wait carries on, with the right video next', !!s && (s.upNext ? s.upNext.title === '059 short' : s.playing === '059 short.mp4'), s && JSON.stringify(s.upNext) + s.playing);
  } catch (e) { check('ran to the end', false, e.stack); } finally { srv.kill('SIGTERM'); await wait(800); srv.kill('SIGKILL'); fs.rmSync(d, { recursive: true, force: true }); }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
