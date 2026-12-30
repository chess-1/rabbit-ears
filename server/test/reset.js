'use strict';
// Removing a channel takes its videos, a reset takes everything, and Home can hide what is on. Nothing else in the folders is touched.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18060, C = 18061, d = fs.mkdtempSync(path.join(os.tmpdir(), 're-reset-')), v = d + '/v', data = d + '/data';
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const get = (p) => fetch(`http://localhost:${C}${p}`), state = async (ch = '') => (await get('/api/state?ch=' + ch)).json(), act = async (type, more = {}) => { const r = await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) }); return { code: r.status, ...(await r.json()) }; };
const until = async (ch, f, ms) => { const t = Date.now(); let s; while (Date.now() - t < ms) { s = await state(ch).catch(() => null); if (s && f(s)) return s; await wait(100); } return null; };
const start = () => spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: data, RABBIT_EARS_VIDEOS: v, SCORES_BASE: 'http://127.0.0.1:1', UPDATE_API: 'http://127.0.0.1:1' }, stdio: ['ignore', 'ignore', 'inherit'] });
(async () => {
  fs.mkdirSync(v); fs.mkdirSync(d + '/photos'); fs.writeFileSync(d + '/photos/keep.jpg', 'x'); execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=640x360:r=30', '-t', '40', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', v + '/Secret trip.mp4']);
  fs.writeFileSync(v + '/notes.txt', 'mine'); fs.mkdirSync(v + '/My own folder'); fs.copyFileSync(v + '/Secret trip.mp4', v + '/My own folder/original.mp4'); fs.mkdirSync(v + '/Channel 9'); fs.copyFileSync(v + '/Secret trip.mp4', v + '/Channel 9/left behind.mp4'); let srv = start();
  try {
    let s = await until('', (x) => x.playing, 12000); const one = s.ch; await act('name', { ch: one, text: 'Kids room' }); s = await act('addChannel', { ch: one }); const two = s.ch, dir = v + '/Channel 2'; fs.copyFileSync(v + '/Secret trip.mp4', dir + '/a.mp4'); fs.writeFileSync(v + '/broken secret.mp4', Buffer.alloc(9000, 5));
    fs.writeFileSync(dir + '/.DS_Store', ''); await until(two, (x) => x.videos.length === 1, 9000); await until(one, (x) => x.videos.length === 2, 9000);
    // hidden
    s = await act('hide', { ch: 'home', value: true }); const text = JSON.stringify([s.home, s.tabs]); check('hide leaves no names on Home', !/secret|kids room/i.test(text) && s.tabs.some((t) => t.name === 'Channel 1'), text); check('but still says how it is going', s.home.rows[1].now === 'Playing' && /left$/.test(s.home.rows[1].info) && s.home.rows[1].next === 'Next video' && /[AP]M$/.test(s.home.rows[1].nextInfo), JSON.stringify(s.home.rows[1]));
    s = await act('play', { ch: one, name: 'Secret trip.mp4' }); s = await act('hide', { ch: 'home', value: false }); check('and shows them again', s.home.rows[1].name === 'Kids room' && s.home.rows[1].now === 'Secret trip');
    // live view
    let r = await get(`/ch/${one}/live.m3u8`), list = await r.text(); const seg = (list.match(/s\d+\.ts/g) || []).at(-1); check('Home can play a channel live', r.status === 200 && !!seg && (await get(`/ch/${one}/${seg}`)).status === 200); check('without counting as someone watching', (await state(one)).viewers === 0);
    // remove a channel
    let f = await (await get('/api/files?ch=' + two)).json(); check('it knows how many videos would go', f.videos === 1 && f.bytes > 1000); s = await act('removeChannel', { ch: two }); check('removing a channel removes its videos and folder', s.code === 200 && !fs.existsSync(dir)); check('other channels keep theirs', fs.existsSync(v + '/Secret trip.mp4'));
    s = await act('addChannel', { ch: one }); const three = s.ch, dir3 = s.folder; fs.writeFileSync(dir3 + '/list.txt', 'mine'); await act('removeChannel', { ch: three }); check('a folder with something else in it stays', fs.existsSync(dir3 + '/list.txt'));
    check('the last channel stays', (await act('removeChannel', { ch: one })).code === 400 && fs.existsSync(v + '/Secret trip.mp4'));
    // the first channel's folder holds the other channels' folders
    s = await act('addChannel', { ch: one }); const four = s.ch; fs.copyFileSync(v + '/Secret trip.mp4', s.folder + '/b.mp4'); await until(four, (x) => x.videos.length === 1, 9000); const dir4 = s.folder; await act('plays', { ch: four, value: 'pictures' }); await act('folderAdd', { ch: four, path: d + '/photos' }); await act('plays', { ch: four, value: 'videos' });
    s = await act('removeChannel', { ch: one }); check('removing the first channel leaves the rest alone', !fs.existsSync(v + '/Secret trip.mp4') && fs.existsSync(dir4 + '/b.mp4') && fs.existsSync(v + '/notes.txt') && fs.existsSync(v + '/My own folder/original.mp4'));
    // reset
    await act('serverName', { ch: 'home', text: 'Our house' }); check('a reset needs the word', (await act('reset', { ch: 'home' })).code === 400 && (await act('reset', { ch: 'home', word: 'yes' })).code === 400); f = await (await get('/api/files?ch=all')).json(); check('it counts every video, old channels too', f.videos === 2, JSON.stringify(f));
    const over = new Promise((ok) => srv.once('exit', ok)); s = await act('reset', { ch: 'home', word: 'RESET' }); check('reset restarts the server', s.code === 200 && await over === 75);
    check('videos and settings are gone', !fs.existsSync(dir4) && !fs.existsSync(v + '/Channel 9') && fs.readdirSync(data).length === 0, fs.readdirSync(data).join()); check('your own files are not', ['/v/notes.txt', '/v/My own folder/original.mp4', '/photos/keep.jpg'].every((x) => fs.existsSync(d + x)) && fs.existsSync(dir3 + '/list.txt'));
    srv = start(); s = await until('', (x) => x.tabs, 12000); check('it starts like the first day', !!s && s.tabs.length === 3 && s.name === 'Home Channel' && !s.videos.length && s.server.name !== 'Our house');
  } catch (e) { check('ran to the end', false, e.stack); } finally { srv.kill('SIGTERM'); await wait(800); srv.kill('SIGKILL'); fs.rmSync(d, { recursive: true, force: true }); }
  console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
