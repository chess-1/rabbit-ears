'use strict';
// Random order: everything once before anything twice, and the guide is right about it.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), { Playlist } = require('../lib/playlist');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18044, C = 18045, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-shuffle-'));
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const make = (n, cfg = {}) => Object.assign(Object.create(Playlist.prototype), { fps: 30, asleep: true, wait: null, cur: null, played: 0, save() {}, items: [...Array(n)].map((_, i) => ({ name: 'v' + i, seconds: 300 + i * 41 })), cfg: { titles: {}, about: {}, space: { on: false, minutes: 30 }, shuffle: { on: false, seed: '', round: 0, done: [] }, ...cfg } });
// lets the clock run and writes down what really plays
function run(p, from, hours) { const out = []; let t = from, was = p.scene; p.coast(0, t); if (p.cur && !p.wait) out.push([p.cur, t]); was = p.scene; for (const end = from + hours * 3600e3; t < end;) { t += 1000; p.coast(30, t); if (p.scene !== was) { was = p.scene; if (!p.wait) out.push([p.cur, t]); } } return out; }
(async () => {
  const T = new Date(2026, 5, 3, 9, 0, 0).getTime();
  for (const spaced of [false, true]) {
    const p = make(7, { space: { on: spaced, minutes: 15 } }); p.shuffle(true); p.coast(0, T); const plan = p.schedule(T, T + 20 * 3600e3, 3000).filter((x) => x.kind === 'video'), real = run(p, T, 12);
    check(`the guide is right twelve hours ahead${spaced ? ', with lined up start times' : ''}`, real.length > 40 && real.every(([n, t], i) => plan[i].name === n && Math.abs(plan[i].start - t) < 2100), real.slice(0, 9).map((x, i) => x[0] + '/' + plan[i].name).join(' '));
    check('everything plays once before anything repeats', [...Array(Math.floor(real.length / 7))].every((_, i) => new Set(real.slice(i * 7, i * 7 + 7).map((x) => x[0])).size === 7)); check('never twice in a row', real.every((x, i) => !i || x[0] !== real[i - 1][0]));
    check('each round is a new order', new Set([...Array(5)].map((_, i) => real.slice(i * 7, i * 7 + 7).map((x) => x[0]).join())).size >= 4);
  }
  { const p = make(6); p.shuffle(true); const a = run(p, T, 0.3).map((x) => x[0]); const left = p.items.map((i) => i.name).filter((n) => !p.mix.done.has(n)); p.play(left.at(-1)); const b = run(p, T, 0.6).map((x) => x[0]); check('one you play yourself does not come twice', new Set([...a, ...b].slice(0, 6)).size === 6, [...a, ...b].join());
    const q = make(5); q.shuffle(true); run(q, T, 0.2); q.items.push({ name: 'new', seconds: 60 }); const c = run(q, T, 0.6).map((x) => x[0]), round = [...new Set([...q.cfg.shuffle.done, ...c])]; check('a video added later still gets its turn this round', c.slice(0, 6).includes('new') && round.includes('new'), c.join());
    const r = make(8); r.shuffle(true); run(r, T, 0.4); const next = r.schedule(T, T + 8 * 3600e3).map((x) => x.name), s = make(8, { shuffle: JSON.parse(JSON.stringify(r.cfg.shuffle)) }); s.play(r.cur, 20); check('a restart carries on with the same order', s.schedule(T, T + 8 * 3600e3).map((x) => x.name).slice(0, 20).join() === next.slice(0, 20).join());
    const two = make(2); two.shuffle(true); const e = run(two, T, 1).map((x) => x[0]); check('two videos take turns, one just repeats', e.every((x, i) => !i || x !== e[i - 1]) && (() => { const o = make(1); o.shuffle(true); return run(o, T, 1).length > 5; })());
    const gone = make(5); gone.shuffle(true); run(gone, T, 0.2); gone.items = gone.items.filter((i) => i.name !== gone.cur); check('taking out the one that is on breaks nothing', gone.schedule(T, T + 3600e3).length > 5); }
  fs.mkdirSync(d + '/v'); for (let i = 1; i < 7; i++) { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=30', '-t', '2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', `${d}/v/${i}.mp4`]); fs.utimesSync(`${d}/v/${i}.mp4`, 1, 1); }
  const srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, AWAKE: '1', NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'inherit'] });
  const state = async () => (await fetch(`http://localhost:${C}/api/state?ch=`)).json(), act = async (type, more) => (await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) })).json();
  try {
    let s; for (let i = 0; i < 100 && !(s && s.playing && s.videos.length === 6); i++) { await wait(150); s = await state().catch(() => null); } await act('space', { key: 'on', value: false }); check('off to begin with', s.shuffle === false); s = await act('shuffle', { value: true }); check('the running order shows the order they will play in', s.shuffle && s.videos[0].name === s.playing && s.videos.slice(1).every((v, i) => !i || v.at >= s.videos[i].at), JSON.stringify(s.videos.map((v) => [v.name, v.at])));
    const say = s.videos.map((v) => v.name), seen = [], t = Date.now(); while (Date.now() - t < 25000 && seen.length < 6) { const n = (await state()).playing; if (n && n !== seen.at(-1)) seen.push(n); await wait(80); } check('and that is what plays', seen.join() === say.join(), seen + ' / ' + say);
    s = await act('shuffle', { value: false }); check('back in order', !s.shuffle && s.videos.map((v) => v.name).join() === '1.mp4,2.mp4,3.mp4,4.mp4,5.mp4,6.mp4');
  } catch (e) { check('ran to the end', false, e.stack); } finally { srv.kill('SIGTERM'); await wait(800); srv.kill('SIGKILL'); fs.rmSync(d, { recursive: true, force: true }); }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
