'use strict';
// Plays sample videos, connects a stand-in camera and checks what viewers would actually receive.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const fakeCamera = require('./fake-camera');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), W = 18080, C = 18081, d = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-test-')), vids = d + '/videos';
let bad = 0, CH = ''; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (more && !ok ? '  -> ' + more : '')); if (!ok) bad++; };
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const clip = (n, color, size, fps, tone, t) => ff('-f', 'lavfi', '-i', `color=${color}:s=${size}:r=${fps}`, ...(tone ? ['-f', 'lavfi', '-i', `sine=${tone}`] : []), '-t', t, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${vids}/${n}`);
const state = async () => (await fetch(`http://localhost:${C}/api/state`)).json();
const act = async (type, more = {}) => { const r = await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) }); return { code: r.status, ...(await r.json()) }; };
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const s = await state(); if (f(s)) return s; await wait(100); } return null; };
const name = ([r, g, b]) => r > 150 && g > 150 && b < 110 ? 'yellow' : r > 150 && g < 110 && b < 110 ? 'red' : g > 80 && r < 90 && b < 90 ? 'green' : b > 150 && r < 90 ? 'blue' : 'other';
// average colour of the centre of the picture, 10 times a second, from the stream itself
function record(sec, at = '620:300') { return new Promise((ok) => { const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-live_start_index', '-1', '-i', `http://localhost:${W}/ch/${CH}/live.m3u8`, '-t', String(sec), '-vf', 'fps=10,scale=1280:720,crop=40:40:' + at + ',scale=1:1,format=rgb24', '-f', 'rawvideo', 'pipe:1', '-t', String(sec), '-ac', '1', '-ar', '8000', '-f', 's16le', 'pipe:3'], { stdio: ['ignore', 'pipe', 'inherit', 'pipe'] }); const v = [], a = []; p.stdout.on('data', (b) => v.push(b)); p.stdio[3].on('data', (b) => a.push(b)); p.on('close', () => { const b = Buffer.concat(v), px = []; for (let i = 0; i + 2 < b.length; i += 3) px.push([b[i], b[i + 1], b[i + 2]]); ok({ px, a: Buffer.concat(a) }); }); }); }
const power = (a, hz, from, to) => { let s = 0, c = 0, n = 0; for (let i = Math.floor(from * 8000); i < to * 8000 && i * 2 + 1 < a.length; i++, n++) { const x = a.readInt16LE(i * 2) / 32768; s += x * Math.sin(2 * Math.PI * hz * i / 8000); c += x * Math.cos(2 * Math.PI * hz * i / 8000); } return n ? 2 * Math.hypot(s, c) / n : 0; };
const runs = (px) => px.map(name).filter((n, i, a) => n !== a[i - 1]);

(async () => {
  fs.mkdirSync(vids);
  clip('1 red.mp4', 'red', '1280x720', 24, 440, 5); clip('2 green tall.mov', 'green', '720x1280', 30, 0, 4); clip('3 yellow.mp4', 'yellow', '640x480', 60, 660, 5); fs.writeFileSync(vids + '/4 broken.mp4', Buffer.alloc(5000, 7));
  const { probe, Decoder } = require('../lib/decoder'), fmt = d + '/formats'; fs.mkdirSync(fmt);
  const how = { mp4: 'libx264 aac', mov: 'libx264 aac', m4v: 'libx264 aac', avi: 'mpeg4 libmp3lame', divx: 'mpeg4 libmp3lame -f avi', wmv: 'wmv2 wmav2', asf: 'msmpeg4 wmav2', mkv: 'libx264 aac', webm: 'libvpx libvorbis', flv: 'flv1 libmp3lame -ar 44100', mpg: 'mpeg2video mp2', vob: 'mpeg2video ac3', ts: 'mpeg2video mp2', m2ts: 'libx264 ac3', '3gp': 'mpeg4 aac', ogv: 'libtheora libvorbis' }, wrong = [];
  for (const [x, c] of Object.entries(how)) {
    const [v, a, ...more] = c.split(' '), f = `${fmt}/a.${x}`; ff('-f', 'lavfi', '-i', 'testsrc=s=640x360:r=25', '-f', 'lavfi', '-i', 'sine=440', '-t', '2', '-pix_fmt', 'yuv420p', '-c:v', v, '-c:a', a, ...more, f);
    const p = await probe(f), k = new Decoder({ input: ['-i', f], w: 1280, h: 720, fps: 30, audio: p.audio }); let n = 0, snd = 0; const t0 = Date.now();
    while (!k.done && Date.now() - t0 < 15000) { while (k.ready(6400)) { k.frame(); n++; snd += k.sound(6400).some((b) => b) ? 1 : 0; } await wait(10); }
    k.stop(); if (!p.ok || !p.audio || n < 55 || n > 66 || snd < 55) wrong.push(`${x} ${n} pictures ${snd} sound`);
  }
  check('plays ' + Object.keys(how).join(', '), !wrong.length, wrong.join('; '));
  const cam = await fakeCamera();
  const espn = http.createServer((q, r) => { r.statusCode = 500; r.end(); }).listen(0); await wait(50);
  const srv = spawn('node', [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, NO_OPEN: '1', WATCH_PORT: W, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: vids, SCORES_BASE: `http://127.0.0.1:${espn.address().port}` }, stdio: ['ignore', 'ignore', 'inherit'] });
  try {
    for (let i = 0; i < 50; i++) { try { await state(); break; } catch { await wait(200); } }
    check('a new channel starts videos every 30 minutes', await (async () => { const { space } = await state(); return space.on && space.minutes === 30; })()); await act('space', { key: 'on', value: false }); await act('between', { key: 'kind', value: 'cut' });
    check('goes on air by itself', !!await until((s) => s.status === 'live' && s.playing, 8000)); CH = (await state()).ch; await wait(3500);
    let r = await record(18), seq = runs(r.px).filter((x) => x !== 'other'); const ring = ['red', 'green', 'yellow'];
    check('plays every video in order and loops', seq.length >= 4 && seq.every((c, i) => !i || c === ring[(ring.indexOf(seq[i - 1]) + 1) % 3]), seq.join(' '));
    check('no gap between videos', r.px.filter((p) => name(p) === 'other').length <= 2, runs(r.px).join(' '));
    check('stream is real time', Math.abs(r.px.length - 180) <= 3, r.px.length + ' samples');
    check('score feed failing does not matter', (await state()).status === 'live');
    check('a file that is not a video is skipped', (await state()).videos.find((v) => v.name.startsWith('4')).bad);
    check('fade refuses without a camera', (await act('fade')).code === 400);
    check('wrong link is explained', /rtsps/.test((await act('addCamera', { link: 'http://x' })).error));
    await act('addCamera', { link: cam.link.replace('testkey', 'nope'), name: 'Old link' });
    check('bad camera link gives a reason', /No camera at that link/.test((await until((s) => s.cameraState === 'error', 15000) || {}).cameraError));
    await act('removeCamera', { id: (await state()).camera });
    await act('addCamera', { link: cam.link, name: 'Driveway' });
    const t = Date.now(), up = await until((s) => s.cameraState === 'ready', 15000); check('UniFi-style secure link connects', !!up, JSON.stringify(cam.seen)); if (up) console.log(`      camera ready in ${((Date.now() - t) / 1000).toFixed(1)} s`);
    check('camera key never reaches the page', !JSON.stringify(await state()).includes('testkey'));
    check('camera key is stored privately', (fs.statSync(d + '/data/settings.json').mode & 0o077) === 0);
    await until((s) => s.playing === '1 red.mp4' && s.elapsed < 1, 20000);
    const rec = record(15); await wait(700); const before = await state(); await act('fade'); await wait(5000); const mid = await state(); await wait(2000); const held = await state(); await act('fade'); r = await rec;
    check('videos wait while the camera is on', mid.program === 'camera' && mid.elapsed === held.elapsed, `${mid.elapsed} ${held.elapsed}`);
    const blues = r.px.map((p) => p[2]), up0 = blues.findIndex((b) => b > 30), up1 = blues.findIndex((b) => b > 235);
    check('fade is gradual, about 2 seconds', up1 - up0 >= 12 && up1 - up0 <= 24, `${(up1 - up0) / 10} s`);
    const seq2 = runs(r.px).filter((x) => x !== 'other'); check('camera, then back to the same video', /red blue red/.test(seq2.join(' ')), seq2.join(' '));
    const s0 = up1 / 10 + 1; check('sound follows the picture', power(r.a, 440, up0 / 10 - 0.6, up0 / 10 - 0.1) > 0.05 && power(r.a, 880, s0, s0 + 2) > 0.05 && power(r.a, 440, s0, s0 + 2) < 0.01, [power(r.a, 440, up0 / 10 - 0.6, up0 / 10 - 0.1), power(r.a, 880, s0, s0 + 2), power(r.a, 440, s0, s0 + 2)].map((x) => x.toFixed(3)).join(' '));
    const clear = async (sec) => { await wait(3500); return (await record(sec, '1160:48')).px.filter((p) => Math.max(...p) > 235 && [...p].sort((a, b) => a - b)[1] < 25).length; };   // the red clip and the camera are one pure color, and the glass of the sign lightens it
    await until((s) => s.program === 'main', 5000); const onVideo = await clear(14); await act('fade'); await until((s) => s.program === 'camera', 5000); const onCamera = await clear(1);
    const pure = (await record(1, '620:300')).px[0] || []; check('colors come out as they went in', Math.max(...pure) >= 222 && pure.filter((x) => x < 40).length === 2, String(pure));
    check('the LIVE tag is only for a camera', onVideo >= 20 && onCamera === 0, `${onVideo} ${onCamera}`); cam.cut();
    check('camera dropping out brings the videos back', !!await until((s) => s.program === 'main', 9000)); await cam.back();
    check('camera reconnects by itself', !!await until((s) => s.cameraState === 'ready', 15000));
    ff('-f', 'lavfi', '-i', "color=red:s=640x360:r=30,drawbox=c=blue:t=fill:enable='lt(mod(t,1),0.2)'", '-f', 'lavfi', '-i', "aevalsrc='if(lt(mod(t,1),0.2),0.5*sin(2*PI*1000*t),0)':s=48000", '-t', '9', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vids + '/6 sync.mp4');
    await until((s) => s.videos.some((v) => v.name === '6 sync.mp4') && s.program === 'main' && !s.fading, 12000); await act('play', { name: '6 sync.mp4' }); await wait(3500);
    const y = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-live_start_index', '-1', '-i', `http://localhost:${W}/ch/${CH}/live.m3u8`, '-t', '4', '-vf', 'fps=30,scale=1280:720,crop=40:40:620:300,scale=1:1,format=rgb24', '-f', 'rawvideo', 'pipe:1', '-t', '4', '-ac', '1', '-ar', '30000', '-f', 's16le', 'pipe:3'], { stdio: ['ignore', 'pipe', 'inherit', 'pipe'] }), yv = [], ya = [];
    y.stdout.on('data', (b) => yv.push(b)); y.stdio[3].on('data', (b) => ya.push(b)); await new Promise((r) => y.on('close', r)); const V = Buffer.concat(yv), A = Buffer.concat(ya);
    const flash = [...Array(Math.floor(V.length / 3)).keys()].map((i) => V[i * 3 + 2] > 120 ? 1 : 0), beep = flash.map((_, i) => { let m = 0; for (let k = i * 1000; k < (i + 1) * 1000 && k * 2 + 1 < A.length; k++) m = Math.max(m, Math.abs(A.readInt16LE(k * 2))); return m > 4000 ? 1 : 0; });
    const edges = (a) => a.map((v, i) => v && !a[i - 1] && i ? i : 0).filter(Boolean), fe = edges(flash), be = edges(beep), gaps = fe.map((f) => be.reduce((m, b) => Math.abs(b - f) < Math.abs(m) ? b - f : m, 99));
    check('picture and sound are in step', gaps.length >= 2 && gaps.every((g) => Math.abs(g) <= 3), gaps.join(' ') + ' pictures apart'); if (gaps.length) console.log(`      sound is within ${Math.max(...gaps.map(Math.abs)) * 33} ms of the picture`);
    await act('pause'); const p1 = await state(); await wait(1000); check('pause holds', (await state()).elapsed === p1.elapsed); await wait(2500); r = await record(1); check('a paused channel shows the nothing-is-playing picture', name(r.px[5]) === 'green' && (await (await fetch(`http://localhost:${W}/api/guide`)).json()).channels[0].items[0].kind === 'off', runs(r.px).join(' ')); await act('start');
    await act('stop'); await wait(3500); r = await record(2); check('stopped channel still streams the off-air card', r.px.length >= 18 && name(r.px[5]) === 'green', runs(r.px).join(' ')); await act('start');
    check('viewers cannot reach the controls', (await fetch(`http://localhost:${W}/api/state`)).status === 404 && (await fetch(`http://localhost:${W}/api/action`, { method: 'POST' })).status === 405);
    check('other websites cannot press the buttons', (await fetch(`http://localhost:${C}/api/action`, { method: 'POST', body: '{"type":"stop"}' })).status === 403);
    const host = await new Promise((ok) => http.get({ host: '127.0.0.1', port: C, path: '/api/state', headers: { Host: 'evil.example' } }, (x) => ok(x.statusCode))); check('control room rejects outside names', host === 403);
    const up2 = await fetch(`http://localhost:${C}/api/video?name=${encodeURIComponent('../../5 new.mp4')}`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: fs.readFileSync(vids + '/3 yellow.mp4') });
    check('dropped-in video is added to the end', up2.status === 200 && !!await until((s) => s.videos.at(-1).name === '5 new.mp4', 8000) && !fs.existsSync(d + '/5 new.mp4'));
    await act('remove', { name: '5 new.mp4' }); check('removing keeps the file', fs.existsSync(vids + '/5 new.mp4') && !(await state()).videos.some((v) => v.name === '5 new.mp4'));
    console.log('      frames skipped because this computer was busy: ' + (await state()).late);
  } catch (e) { check('test finished', false, e.stack); }
  srv.kill('SIGTERM'); cam.stop(); espn.close(); await wait(500); check('shuts down cleanly', srv.exitCode === 0, String(srv.exitCode));
  fs.rmSync(d, { recursive: true, force: true }); console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
