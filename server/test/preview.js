'use strict';
// The Preview channel, the order of the tabs, and descriptions.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const { Clips, spot } = require('../lib/clips'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18070, C = 18071, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-preview-'));
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const state = async (ch = '') => (await fetch(`http://localhost:${C}/api/state?ch=${ch}`)).json(), guide = async () => (await (await fetch(`http://localhost:${W}/api/guide`)).json()).channels;
const act = async (type, more = {}) => { const r = await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) }); return { code: r.status, ...(await r.json()) }; };
const until = async (ch, f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await state(ch).catch(() => null); if (s && f(s)) return s; await wait(100); } return null; };
const clip = (f, color, t) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=30`, '-f', 'lavfi', '-i', 'sine=440', '-t', t, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', f]);
const rgb = async () => { const r = await fetch(`http://localhost:${C}/api/preview?ch=preview&of=program`); if (r.status !== 200) return null; const b = Buffer.from(await r.arrayBuffer()), i = 30 * 320 + 160, q = 15 * 160 + 80, Y = 1.164 * (b[i] - 16), U = b[57600 + q] - 128, V = b[72000 + q] - 128, p = [Y + 1.793 * V, Y - 0.213 * U - 0.533 * V, Y + 2.112 * U]; return p[0] > 150 && p[1] < 100 ? 'red' : p[2] > 150 && p[0] < 100 ? 'blue' : p[1] > 70 && p[0] < 60 ? 'teal' : 'other'; };

(async () => {
  // choosing, without playing
  const spots = [...Array(400)].map(() => spot(3600, 60)); check('clips start anywhere in the video', Math.min(...spots) < 200 && Math.max(...spots) > 3300 && Math.max(...spots) <= 3540 && spots.filter((s) => s < 5).length < 10);
  check('next time round is a different part', [...Array(200)].every(() => Math.abs(spot(3600, 60, 1000) - 1000) > 20)); check('a short video plays whole', spot(40, 60) === 0);
  const fake = (id, n) => { const list = [...Array(n)].map((_, i) => ({ name: id + i, seconds: 600 })), pl = { playable: list }; return { id, cfg: { plays: 'videos' }, mixer: { status: 'live' }, playlist: pl, main: pl }; }, chs = [fake('a', 5), fake('b', 3), fake('c', 1)];
  const k = new Clips({ cfg: { clips: { seconds: 60, lineup: true } }, sources: () => chs, fps: 30 }), got = [...Array(400)].map(() => k.choose()), clips = got.filter((x) => !x.card);
  check('never the same channel twice in a row', clips.every((x, i) => !i || x.ch !== clips[i - 1].ch)); const a = clips.filter((x) => x.ch.id === 'a').map((x) => x.name); check('every video has its turn before one repeats', [...Array(Math.floor(a.length / 5))].every((_, i) => new Set(a.slice(i * 5, i * 5 + 5)).size === 5));
  check('the list comes after every round', got.every((x, i) => (i % 4 === 3) === !!x.card)); check('the order changes', new Set([...Array(40)].map((_, i) => clips.slice(i * 3, i * 3 + 3).map((x) => x.ch.id).join(''))).size > 3);

  fs.mkdirSync(d + '/v', { recursive: true }); clip(d + '/v/1 red.mp4', 'red', 5); clip(d + '/v/2 red.mp4', 'red', 5); clip(d + '/v/3 blue.mp4', 'blue', 5);
  const start = () => spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'inherit'] }); let srv = start();
  try {
    let s = await until('', (x) => x.status === 'live' && x.playing, 12000); const one = s.ch; await act('name', { ch: one, text: 'Home' });
    check('preview is the first tab, off to begin with', s.tabs[0].id === 'preview' && s.tabs[0].status === 'off' && s.ch !== 'preview' && (await guide()).length === 1); s = await state('preview'); check('its tab opens while it is off', s.plays === 'preview' && !s.clips.on && await rgb() === null);
    s = await act('addChannel', { ch: one }); const two = s.ch; check('new channel starts every 30 minutes too', s.space.on && s.space.minutes === 30); fs.copyFileSync(d + '/v/3 blue.mp4', s.folder.replace(/^~/, os.homedir()) + '/blue.mp4'); fs.utimesSync(d + '/v/Channel 2/blue.mp4', 1, 1); await until(two, (x) => x.videos.length, 8000); await act('name', { ch: two, text: 'Kids' }); await act('start', { ch: two });
    s = await act('preview', { ch: 'preview', key: 'on', value: true }); check('it turns on', s.ch === 'preview' && s.clips.on); let g = await guide(); check('it is first in the guide', g[0].id === 'preview' && g[0].items[0].kind === 'preview' && g.length === 3);
    const seen = new Set(), pics = new Set(); let card = false; const t = Date.now(); while (Date.now() - t < 45000 && !(card && seen.size === 2 && pics.has('teal'))) { s = await state('preview'); const n = s.clips.now; if (n && n.channel) { seen.add(n.channel); pics.add(await rgb()); } if (n && !n.channel) { card = true; pics.add(await rgb()); } await wait(250); }
    check('clips from every channel, then the list', seen.has('Home') && seen.has('Kids') && card && pics.has('red') && pics.has('blue') && pics.has('teal'), [...seen, ...pics].join(' '));
    check('the guide says what the clip is', !!await (async () => { for (let i = 0; i < 80; i++) { if (/ on (Home|Kids)$/.test((await guide())[0].items[0].now)) return true; await wait(250); } })());
    const m3u = await fetch(`http://localhost:${W}/ch/preview/live.m3u8`); check('it can be watched', m3u.status === 200 && /\.ts/.test(await m3u.text()));
    await act('lockPin', { ch: two, pin: '1234' }); s = await state('preview'); check('a locked channel is left out at once', !s.clips.from.find((x) => x.id === two).on); await wait(1500); let leak = false; for (let i = 0; i < 24; i++) { const n = (await state('preview')).clips.now; if (n && n.channel === 'Kids') leak = true; await wait(500); } check('nothing from it is shown', !leak);
    s = await act('preview', { ch: 'preview', key: 'from', id: two, value: true }); check('unless you tick it', s.clips.from.find((x) => x.id === two).on);
    check('channel buttons do nothing on the preview tab', (await act('stop', { ch: 'preview' })).code === 400 && (await act('removeChannel', { ch: 'preview' })).code === 400);
    // order of the tabs
    s = await act('moveChannel', { ch: two, to: 0 }); check('moving a tab moves it in the guide', s.tabs.map((x) => x.id).join() === ['preview', two, one].join() && (await guide()).map((x) => x.id).join() === ['preview', two, one].join(), s.tabs.map((x) => x.name).join());
    // names and descriptions
    s = await act('title', { ch: one, name: '1 red.mp4', text: 'Lake day', about: 'Everyone on the boat.\nSummer 2026' }); check('a description is kept with the video', s.videos[0].about === 'Everyone on the boat. Summer 2026' && s.videos[0].title === 'Lake day'); g = await guide(); check('and shows in the guide', g[2].items.some((x) => x.title === 'Lake day' && /boat/.test(x.about)) && !JSON.stringify(g[1]).includes('blue'));
    srv.kill('SIGTERM'); await wait(1500); srv = start(); s = await until('preview', (x) => x.clips.now, 15000); check('all of it is remembered after a restart', !!s && s.clips.on && s.tabs[1].id === two && (await state(one)).videos[0].about.length > 5);
    s = await act('title', { ch: one, name: '1 red.mp4', text: '', about: '' }); check('and can be cleared', s.videos[0].title === '1 red' && !s.videos[0].about);
    s = await act('preview', { ch: 'preview', key: 'on', value: false }); check('turned off, it leaves the guide', !(await guide()).some((x) => x.id === 'preview') && s.tabs[0].status === 'off');
  } catch (e) { check('ran to the end', false, e.stack); } finally { srv.kill('SIGTERM'); await wait(800); srv.kill('SIGKILL'); fs.rmSync(d, { recursive: true, force: true }); }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
