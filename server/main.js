'use strict';
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync, execFile, spawn } = require('child_process'), { pipeline } = require('stream');
const { cfg, save, forget, dataDir, videoDir, mac, newChannel } = require('./lib/store');
const { FFMPEG } = require('./lib/decoder'), { TYPES } = require('./lib/playlist'), { Camera, parseLink, shown } = require('./lib/camera'), { Graphics, setBrand, setAlways } = require('./lib/graphics'), { isPicture, tidy, sized } = require('./lib/canvas'), { Radio, stations, KINDS } = require('./lib/radio'), { Accounts, No } = require('./lib/accounts'), { Public, device: deviceOf } = require('./lib/public'), { Night, info: macInfo, lockSettings } = require('./lib/night');
const { roomy, count } = require('./lib/pieces'), app = require('./lib/apponly'), askpage = require('./lib/askpage'), { Stations } = require('./lib/stations'), { Ads } = require('./lib/ads'), sealed = require('./lib/sealed'), { Health } = require('./lib/health'), { Wall } = require('./lib/wall'), { Space } = require('./lib/space'), { near, known } = require('./lib/near'), { Counts } = require('./lib/counts'), files = require('./lib/files'), { Scores, LABEL } = require('./lib/scores'), { Channel } = require('./lib/channel'), { shrink } = require('./lib/mixer'), { Updater, validRepo } = require('./lib/updater'), { Site, hasIndex, hasHelper, tooWide } = require('./lib/site'), keep = require('./lib/keep'), { pipeline: pipelineP } = require('stream/promises'), { okPin, setPin, newPass, tryPin, mayWatch } = require('./lib/lock');

const WATCH = +process.env.WATCH_PORT || 8080, CONTROL = +process.env.CONTROL_PORT || 8081, MOST = 10;
let encoders;
try { encoders = execFileSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
catch (e) { console.error(e.code === 'ENOENT' ? 'Error: ffmpeg is needed and was not found. On a Mac, run:  brew install ffmpeg' : 'Error: macOS did not let ffmpeg run. Open System Settings > Privacy & Security, click Open Anyway next to ffmpeg, then open Rabbit Ears again.'); process.exit(1); }
// Used on a downloaded update before it is swapped in: load everything, draw one picture, leave.
if (process.argv.includes('--self-test')) { new Graphics(1280, 720).offAir({ look: 'bars', text: 'Test', image: '' }).then((b) => process.exit(b.length === 1280 * 720 * 1.5 ? 0 : 1)); return; }

// 1080 lines on a Mac that is quick enough. Your own choice in Server settings counts for more
const S = cfg.server; if (!S.picture && mac) S.height = os.cpus().length >= 8 ? 1080 : 720;
if (process.env.PICTURE) S.height = +process.env.PICTURE;
const H = S.height === 1080 ? 1080 : 720, W = H * 16 / 9, fps = 30, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rabbit-ears-'));
const brandFile = path.join(dataDir, 'brand.png'); try { if (S.brand) setBrand(S.brand, fs.readFileSync(brandFile)); } catch { S.brand = ''; } setAlways(S.brandAlways);     // your own logo
const channels = [], scores = new Scores(() => cfg.preview.clips.on ? [cfg.preview, ...cfg.channels] : cfg.channels, () => { channels.forEach((c) => c.drawScores()); if (outer) outer.drawScores(); }); let outer = null;      // outer: the Preview channel people outside see. It is not in the list of channels
const own = () => channels.filter((c) => !c.preview), extra = () => channels.find((c) => c.preview);   // the Preview channel, when on, is first
const ads = new Ads({ file: path.join(dataDir, 'ads.json') }); ads.use(typeof S.ads === 'string' ? S.ads : '');      // the commercials, the same for every channel
const open = (c, more = {}) => { const ch = new Channel({ ads, ...more, cfg: c, server: S, scores, save, videoDir, dataDir, tmp, W, H, fps, encoder: encoders.includes('h264_videotoolbox') ? 'h264_videotoolbox' : 'libx264' }); if (more.sources) channels.unshift(ch); else channels.push(ch); return ch; };
cfg.channels.forEach((c) => open(c));
// What people outside may see: public channels, and a preview of its own made only from those. Everything else about it is set on the Preview tab
const isPublic = (c) => c.cfg.public === true && !c.spatial, inOuter = (c) => isPublic(c) && (S.public.pick[c.id] ?? !(c.cfg.lock.on || c.cfg.adult));
// Clips from a channel are that channel too: the preview is for an account that may watch everything in it
function runOuter() {
  const want = S.public.on && cfg.preview.clips.on && own().some(inOuter); if (want === !!outer) return; if (!want) { outer.close(); outer = null; return; }
  outer = new Channel({ cfg: Object.create(cfg.preview, { id: { value: 'outside', enumerable: true } }), sources: () => own().filter(inOuter), server: S, scores, save, videoDir, dataDir, tmp, W, H, fps, encoder: encoders.includes('h264_videotoolbox') ? 'h264_videotoolbox' : 'libx264' }); outer.goOnAir();
}
const accounts = new Accounts(path.join(dataDir, 'accounts.json'));
const night = new Night({ cfg: S.night, save }), began = Date.now();
const inPreview = (c) => cfg.preview.clips.pick[c.id] ?? !(c.cfg.lock.on || c.cfg.adult || c.spatial);           // a locked, 18+ or spatial channel only if you say so
// music for the Preview channel, instead of the sound of the videos
async function runMusic(list) {
  const ch = extra(), o = cfg.preview.clips.music; if (!ch) return; const m = ch.mixer; if (m.music) m.music.close(); m.music = null; if (!o.on || !o.station || ch.asleep) return;
  // picked for you rather than by you: if it is down, the next ones in the list are tried
  if (!list) { list = [o.station]; const s = o.station; if (o.auto) { try { list.push(...(await stations({ kind: o.kind })).filter((x) => x.url !== s.url).slice(0, 5)); } catch {} if (o.station !== s || !o.on || extra() !== ch || ch.asleep || m.music) return; } }
  m.music = new Radio({ list, fps, onStation: (s) => { o.station = s; save(); } });
}
function runPreview(on) { const now = extra(); if (on && !now) open(cfg.preview, { sources: () => own().filter(inPreview), onWake: () => { if (extra()) runMusic(); } }).goOnAir(), runMusic(); else if (!on && now) { channels.splice(channels.indexOf(now), 1); now.close(); } }
{ const back = cfg.resume; cfg.resume = null; save(); for (const c of own()) { const b = back && back[c.id]; if (b ? b.on : S.startOnAir) c.goOnAir(b); } runPreview(cfg.preview.clips.on); }

// ---- helpers
class Refuse extends Error {}
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, max);
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
const file = (res, p, type, cache) => fs.readFile(p, (e, b) => { if (e) return send(res, 404, { error: 'Not found' }); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache || 'no-cache' }); res.end(b); });
const pub = (n) => path.join(__dirname, 'public', n), fontsDir = (p) => path.join(path.dirname(require.resolve(p + '/package.json')), 'files');
const FONTS = { '400': ['@fontsource/barlow', 'barlow-latin-400-normal.woff2'], '600': ['@fontsource/barlow', 'barlow-latin-600-normal.woff2'], head: ['@fontsource/barlow-condensed', 'barlow-condensed-latin-700-normal.woff2'] };
const font = (res, n) => Object.hasOwn(FONTS, n) ? file(res, path.join(fontsDir(FONTS[n][0]), FONTS[n][1]), 'font/woff2', 'max-age=86400') : send(res, 404, { error: 'Not found' });
const ART = { '/icon.svg': 'image/svg+xml', '/logo.svg': 'image/svg+xml', '/icon.png': 'image/png' }, art = (res, p) => file(res, pub(p.slice(1)), ART[p], 'max-age=3600');
const SIZES = [132, 264, 400], brandSizes = new Map();
const brandArt = (res, req) => { const h = +(/[?&]h=(\d{1,4})\b/.exec(req.url) || [])[1]; if (!S.brand || !SIZES.includes(h)) return S.brand ? file(res, brandFile, 'image/png', 'max-age=86400') : send(res, 404, { error: 'Not found' }); const k = S.brand + ' ' + h; if (!brandSizes.has(k)) { if (brandSizes.size > 6) brandSizes.clear(); try { brandSizes.set(k, sized(fs.readFileSync(brandFile), h)); } catch { return file(res, brandFile, 'image/png', 'no-cache'); } } res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' }); res.end(brandSizes.get(k)); };      // its address changes with the logo
const readBody = (req, max) => new Promise((ok, no) => { let n = 0; const a = []; req.on('data', (b) => { n += b.length; if (n > max) { no(new Refuse('That is too large.')); req.destroy(); } else a.push(b); }); req.on('end', () => ok(Buffer.concat(a))); req.on('error', no); });
const byId = (id) => channels.find((c) => c.id === id);
// This Mac's address on the home network. Skips VPNs and virtual networks.
function addresses() {
  const rank = (n) => /^en0$/.test(n) ? 0 : /^(en|eth|wl)/.test(n) ? 1 : 2;
  return Object.entries(os.networkInterfaces()).filter(([n]) => !/^(utun|ipsec|ppp|bridge|vmnet|vnic|docker|awdl|llw|tun|tap|cscotun)/.test(n)).flatMap(([n, l]) => l.filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => [rank(n), i.address])).sort((a, b) => a[0] - b[0]).map(([, a]) => `http://${a}:${port}`);
}
// The address people are given: found by itself, or one you typed. Either way it is opened now and then to see that it answers.
const RUN = crypto.randomUUID(), SELF = crypto.randomBytes(24).toString('hex'); let port = WATCH, watch, checked = { url: '', at: 0, state: 'checking' };
const names = () => { let h = ''; try { h = new URL(S.address).hostname; } catch {} return [h, S.public.name]; };      // names of your own that lead here
const address = () => S.address || addresses()[0] || `http://localhost:${port}`;
async function checkAddress() {
  const url = address(); if (checked.url !== url) checked = { url, at: Date.now(), state: 'checking' }; else checked.at = Date.now();
  let ok = false; try { const r = await fetch(url + '/api/guide', { headers: { cookie: 're_self=' + SELF }, signal: AbortSignal.timeout(3000), redirect: 'error' }); ok = (await r.json()).run === RUN; } catch {}
  if (checked.url === url) checked.state = ok ? 'ok' : 'bad';
}
const addressState = () => { if (checked.url !== address() || Date.now() - checked.at > 10000) checkAddress(); return checked.state; };
const listen = (p) => new Promise((ok, no) => { const s = http.createServer(viewer); s.on('connection', (k) => { if (!near(k.remoteAddress)) k.destroy(); }); s.once('error', no); s.listen(p, () => { s.off('error', no); s.on('error', (e) => console.error(e.message)); ok(s); }); });
// Open the web address on this port. If something else is using it, take the next free one.
async function openPort(p, exact) {
  for (let i = 0; ; i++, p++) { if (p === CONTROL) continue; try { const s = await listen(p), old = watch; watch = s; port = p; if (old) { old.close(); old.closeAllConnections(); } return; } catch (e) { if (exact || i > 20 || e.code !== 'EADDRINUSE') throw e; } }
}
// ---- your own website, from a folder
const site = new Site(RUN, (dir) => { if (S.site.saves !== dir && okSaves(dir)) { S.site.saves = dir; save(); } }, names); let siteSeen = { url: '', at: 0, state: 'checking' }, siteError = '';
const siteUrl = (p = S.site.port) => { const u = new URL(address()); return `http://${u.hostname}:${p}`; };
async function checkSite() {
  const url = siteUrl(); siteSeen = { url, at: Date.now(), state: siteSeen.url === url ? siteSeen.state : 'checking' }; let ok = false;
  try { const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(3000), redirect: 'error' }); ok = r.headers.get('x-rabbit-ears-run') === RUN; } catch {} if (siteSeen.url === url) siteSeen.state = ok ? 'ok' : 'bad';
}
const siteState = () => { const c = S.site; if (!c.on) return 'off'; if (!hasIndex(c.folder)) return 'noindex'; if (!site.server) return 'closed'; if (siteSeen.url !== siteUrl() || Date.now() - siteSeen.at > 10000) checkSite(); return siteSeen.state; };
// `free`: when nobody has picked this port, a busy one just means the next one
async function openSite(p, free) {
  for (let i = 0; ; p++, i++) {
    if (p === CONTROL || p === port) { if (free) continue; throw new Refuse(`${p} is already used by Rabbit Ears. Pick another number.`); }
    try { site.dir = S.site.folder; site.store(S.site.storage); if (site.port !== p) await site.open(p); S.site.port = p; siteError = ''; return checkSite(); }
    catch (e) { if (e.code !== 'EADDRINUSE') throw new Refuse('The website could not be opened.'); if (!free || i > 20) throw new Refuse(`Something else on this Mac is using ${p}. Pick another number.`); }
  }
}
// What the website has saved: backing it up, bringing a backup in, and going back to what was there before. See lib/keep.js
const inside = (a, b) => (path.resolve(a) + path.sep).startsWith(path.resolve(b) + path.sep);
const okSaves = (d) => !!d && path.isAbsolute(d) && !inside(dataDir, d) && !inside(S.site.folder || d + 'x', d) && (path.dirname(path.resolve(d)) === path.join(os.homedir(), keep.SUPPORT) || !tooWide(fs.existsSync(d) ? d : path.dirname(d)));     // never this server's own folder, nor the website itself
let keeping = '', brought = null; const drop = () => { if (brought) fs.rmSync(brought.work, { recursive: true, force: true }); brought = null; };
const one = async (what, work) => { if (keeping) throw new Refuse('Wait for the last export or import to finish.'); keeping = what; try { return await work(); } catch (e) { if (e instanceof keep.Bad) throw new Refuse(e.message); if (e.code === 'ENOSPC') throw new Refuse('There is not enough space for that.'); if (['EACCES', 'EPERM', 'EROFS'].includes(e.code)) throw new Refuse('Rabbit Ears may not save in that folder. Pick another one.'); throw e; } finally { keeping = ''; } };
const needSaves = () => { if (!S.site.saves || !fs.existsSync(S.site.saves)) throw new Refuse('The website has not saved anything yet.'); return S.site.saves; };
function adsFolder(f) {
  f = realFolder(f); if (tooWide(f)) throw new Refuse('Pick the folder that holds just your commercials, not your whole home folder.');
  if (own().some((c) => c.videoDir && [c.videoDir, fs.realpathSync(c.videoDir)].includes(f))) throw new Refuse('That folder holds a channel\'s own videos. Pick another one for commercials.');
  S.ads = f; ads.use(f);
}
async function siteFolder(f) {
  f = realFolder(f); if (tooWide(f)) throw new Refuse('Pick the folder that holds just your website, not your whole home folder.');
  if (!hasIndex(f)) throw new Refuse('There is no index.html in that folder. Pick the folder it is in.');
  const first = !S.site.folder; if (f !== S.site.folder) { S.site.storage = false; S.site.saves = S.site.kept = ''; } S.site.folder = f; site.dir = f; site.store(S.site.storage); if (first || S.site.on) { await openSite(S.site.port, first); S.site.on = true; }
}
function readAddress(v) {
  v = String(v || '').trim(); if (!/^[a-z]+:\/\//i.test(v)) v = 'http://' + v;
  let u; try { u = new URL(v); } catch { throw new Refuse('Type an address like http://192.168.1.42:8080.'); }
  if (u.protocol !== 'http:') throw new Refuse('The address has to start with http://.');
  const typed = /^http:\/\/[^/]*:(\d+)/i.exec(v), p = typed ? +typed[1] : port;
  if (p < 1024 || p > 65535) throw new Refuse('Use a number from 1024 to 65535 after the colon, like 8080.'); if (p === CONTROL) throw new Refuse(`${CONTROL} is used by this control room. Pick another number.`);
  return { url: `http://${u.hostname}:${p}`, p };
}

// The original file, any part of it, for the headset. It is found by a scrambled name, never by a path from outside.
const keyOf = (name) => crypto.createHash('sha256').update(name).digest('hex').slice(0, 16);
function original(req, res, f) {
  fs.stat(f, (e, s) => {
    if (e || !s.isFile()) return send(res, 404, { error: 'Not found' }); const type = /\.(mov|aivu)$/i.test(f) ? 'video/quicktime' : 'video/mp4', r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, b = s.size - 1;
    if (r && (r[1] || r[2])) { if (r[1]) { a = +r[1]; if (r[2]) b = Math.min(b, +r[2]); } else a = Math.max(0, s.size - +r[2]); if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${s.size}` }); return res.end(); } }
    res.writeHead(r ? 206 : 200, { 'Content-Type': type, 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=60', ...(r ? { 'Content-Range': `bytes ${a}-${b}/${s.size}` } : {}) }); if (req.method === 'HEAD') return res.end();
    pipeline(fs.createReadStream(f, { start: a, end: b, highWaterMark: 1 << 20 }), res, () => {});        // large pieces: a spatial video is big, and the server has other work to do between them
  });
}
// A channel that was resting needs a moment before there is something to play
async function stream(c, res) {
  const cold = c.asleep, from = Date.now(); c.touch(); const f = path.join(c.dir, 'live.m3u8'); let gone = false, n = 0, t = ''; res.on('close', () => { gone = true; });
  while (Date.now() < from + 9000 && !gone && !c.closed) { try { t = fs.readFileSync(f, 'utf8'); } catch { t = ''; } n = count(t); if (n > 1) break; c.touch(); await new Promise((r) => setTimeout(r, 40)); }
  if (cold) console.log(`${new Date().toLocaleString('en-US')}  ${gone ? 'a viewer left before a resting channel was ready, after' : n > 1 ? 'a resting channel was ready in' : 'a resting channel was NOT ready after'} ${((Date.now() - from) / 1000).toFixed(1)} s`); if (gone) return; if (!t) return send(res, 404, { error: 'Not found' });
  res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }); res.end(roomy(t));
}
const others = new Stations();      // other people's, from the list on GitHub
const crumb = (req, name) => { for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return ''; };
// Signing in at home, with the same accounts as outside. The pass is one that only works here
const keepIn = (v, age) => `re_me=${v}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax`;
async function door(req, res, p) {
  const o = req.headers.origin; if (o && o !== 'http://' + req.headers.host || !/^application\/json\b/.test(req.headers['content-type'] || '')) return send(res, 403, { error: 'Not allowed' });
  const pass = crumb(req, 're_me'); if (p === '/api/logout') { if (accounts.check(pass, true)) accounts.leave(pass); res.setHeader('Set-Cookie', keepIn('', 0)); return send(res, 200, { ok: true }); }
  let j; try { j = JSON.parse(await readBody(req, 5000)); } catch {} const from = req.socket.remoteAddress, device = deviceOf(req.headers['user-agent']), b = p === '/api/swap' ? j || {} : sealed.open(j); if (!b) return send(res, 400, { error: 'That took too long. Try again.' });
  if (S.webHome === 'ask' && p !== '/api/request' && !/^RabbitEars\//.test(req.headers['user-agent'] || '')) return send(res, 403, app.NO);       // a browser has nothing to sign in to
  if (p === '/api/request') { if (S.askHome === false) return send(res, 403, { error: 'Requests are turned off.' }); try { await accounts.request({ ...b, from }); } catch (e) { if (!(e instanceof No)) throw e; return send(res, e.code === 429 ? 429 : 400, { error: e.message }); } return send(res, 200, { ok: true }); }
  const r = p === '/api/login' ? await accounts.login({ user: String(b.user ?? ''), word: String(b.word ?? ''), from, device, home: true }) : accounts.swap({ ticket: b.ticket, id: b.id, from, home: true }); if (r.token) res.setHeader('Set-Cookie', keepIn(r.token, 60 * 86400)); const { code, token, ...more } = r; send(res, code, more);
}
async function prove(req, res) { let b; try { b = JSON.parse(await readBody(req, 1000)); } catch {} const c = app.prove(S, b); if (!c) return send(res, 403, app.NO); res.setHeader('Set-Cookie', c); send(res, 200, { ok: true }); }
// ---- what viewers can reach: the page, the guide and the streams, nothing else
function viewer(req, res) {
  const p = req.url.split('?')[0]; let m; if (!known(req.headers.host, names())) return send(res, 403, { error: 'This server does not know that name. Use the address on the Home page of the control room.' });
  if (req.method === 'POST' && ['/api/login', '/api/swap', '/api/request', '/api/logout'].includes(p)) { if (!S.homeAuth && !(p === '/api/request' && S.webHome === 'ask')) return send(res, 404, { error: 'Not found' }); return void door(req, res, p).catch((e) => { if (!res.headersSent) send(res, e.code === 429 ? 429 : 500, { error: e.code === 429 ? e.message : 'Try again.' }); }); }
  if (req.method === 'POST' && (p === '/api/unlock' || p === '/api/lock')) { const w = S.homeAuth && accounts.check(crumb(req, 're_me'), true); if (S.homeAuth && !w) return send(res, 401, { error: 'Sign in first.', login: true, home: true }); return void unlock(req, res, p === '/api/lock', undefined, w ? (c) => c.id === 'tv' || !!c.mixer && accounts.mayHome(w.a, c.id, isPublic(c)) : undefined).catch(() => { if (!res.headersSent) send(res, 400, { error: 'Try again.' }); }); }
  if (req.method === 'POST' && p === '/api/prove') return void prove(req, res).catch(() => { if (!res.headersSent) send(res, 400, { error: 'Try again.' }); });
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Watching only' });
  if (p === '/api/app') return send(res, 200, { n: app.word() });
  const self = crumb(req, 're_self') === SELF;              // this server, looking at its own address
  // only the apps: a browser gets a page that says so, and nothing else
  if (S.webHome !== 'watch' && !self && !app.ok(S, req)) {
    const asks = S.webHome === 'ask'; if (p === '/') return asks ? outside.askPage(res, false, true) : outside.page(res, 'app-only.html');
    if (Object.hasOwn(ART, p)) return art(res, p); if (p.startsWith('/font/')) return font(res, p.slice(6)); if (p === '/brand.png') return brandArt(res, req); if (asks && p === '/api/key') return send(res, 200, sealed.give()); if (asks && p === '/app-qr.svg' && S.public.app) return send(res, 200, askpage.qr(S.public.app), 'image/svg+xml');
    if (p !== '/api/away') return send(res, 403, app.NO);
  }
  // signing in at home, when you ask for it: until then there is the sign-in page and nothing else
  const me = S.homeAuth && !self ? accounts.check(crumb(req, 're_me'), true) : null, shut = S.homeAuth && !self && !me, sees = (c) => !S.homeAuth || self || !!me && (c.preview || c === outer ? accounts.may(me.a, 'preview') : accounts.mayHome(me.a, c.id, isPublic(c)));
  // the preview has clips of every channel in it, so someone who may not watch them all gets the one that is made for outside
  const from = (id) => { let c = byId(id); if (c && c.preview && me && !me.a.all) c = outer; return c && sees(c) ? c : undefined; };
  if (p === '/api/up') return send(res, 200, { up: RUN, ask: S.askHome !== false, home: true, login: S.homeAuth }); if (p === '/api/key') return send(res, 200, sealed.give()); if (p === '/nacl.js') return file(res, pub('nacl.js'), 'text/javascript', 'max-age=86400');
  if (shut) { if (p === '/') return outside.page(res, 'login.html'); if (p === '/brand.png') return brandArt(res, req); if (Object.hasOwn(ART, p)) return art(res, p); if (p.startsWith('/font/')) return font(res, p.slice(6)); if (p !== '/api/away' && p !== '/') return send(res, 401, { error: 'Sign in first.', login: true, home: true }); }
  // a locked channel gives its name and nothing else until this device has entered the PIN
  // spatial channels are only for the Vision Pro app, so nothing else is told about them
  const vision = /[?&]for=vision\b/.test(req.url);
  // an Apple TV is shared, so it can have a PIN of its own: until it is entered the app is told nothing
  const tv = /[?&]for=tv\b/.test(req.url) && S.tv.lock.on ? { ask: !mayWatch(S, S.tv, req), each: S.tv.each } : undefined;
  if (p === '/api/guide') return send(res, 200, { server: S.name, brand: S.brand ? `/brand.png?${S.brand}&h=400` : undefined, run: RUN, now: Date.now(), tv, me: me ? { name: me.a.name, until: me.a.until || undefined } : undefined, channels: tv && tv.ask ? [] : channels.map((c) => c.preview ? from(c.id) : sees(c) ? c : undefined).filter((c) => c && (vision || !c.spatial)).map((c) => c === outer ? { ...c.guide(), id: 'preview', locked: false, open: true } : mayWatch(S, c.cfg, req) ? { ...c.guide(), locked: c.cfg.lock.on, open: true, spatial: c.spatial || undefined } : { id: c.id, name: c.cfg.name, status: c.mixer.status, adult: c.cfg.adult || undefined, locked: true, open: false, items: [{ kind: 'locked', title: 'Locked' }] }) });
  const on = (c) => { if (me) { me.d.ch = c === outer ? 'outside' : c.id; me.d.at = Date.now(); } const w = req.socket.remoteAddress + (req.headers['user-agent'] || ''); if (!self) counts.seen(c === outer ? 'preview' : c.id, me ? me.d.id : w, me ? 'account ' + me.a.id : w, true); };
  if ((m = /^\/ch\/([a-z0-9]+)\/(live\.m3u8|thumb\.jpg|s\d+\.ts)$/.exec(p))) {
    const c = from(m[1]); if (!c) return send(res, 404, { error: 'Not found' }); if (c !== outer && !mayWatch(S, c.cfg, req)) return send(res, 403, { error: 'This channel is locked.' });
    if (m[2] === 'thumb.jpg') return c.thumb().then((b) => b ? (res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=10' }), res.end(b)) : send(res, 404, { error: 'Not found' }), () => send(res, 500, { error: 'No picture' }));
    if (c.spatial && m[2] !== 'thumb.jpg') return send(res, 404, { error: 'This channel is for Apple Vision Pro.' });
    if (m[2] === 'live.m3u8') { on(c); c.viewers.set(req.socket.remoteAddress + (req.headers['user-agent'] || ''), Date.now()); return stream(c, res); }
    return file(res, path.join(c.dir, m[2]), 'video/mp2t', 'private, max-age=60');
  }
  if ((m = /^\/api\/ready\/([a-z0-9]+)$/.exec(p))) { const c = from(m[1]); if (c && c.mixer.status === 'live' && (c === outer || mayWatch(S, c.cfg, req))) c.touch(); return send(res, 200, { ok: true }); }
  if ((m = /^\/ch\/([a-z0-9]+)\/(playing|off\.mp4|v\/([0-9a-f]{16})\.[a-z0-9]{2,5})$/.exec(p))) {
    const c = from(m[1]); if (!c || !c.spatial) return send(res, 404, { error: 'Not found' }); if (!mayWatch(S, c.cfg, req)) return send(res, 403, { error: 'This channel is locked.' });
    if (m[2] === 'off.mp4') return void c.offClip().then((f) => f ? original(req, res, f) : send(res, 404, { error: 'Not found' }));
    if (m[2] === 'playing') { on(c); c.viewers.set(req.socket.remoteAddress + (req.headers['user-agent'] || ''), Date.now()); const o = c.playing(); if (o.video) { o.video.url = `/ch/${c.id}/v/${keyOf(o.video.name)}${path.extname(o.video.name).toLowerCase()}`; delete o.video.name; } else if (c.mixer.off) { c.offClip(); o.off = `/ch/${c.id}/off.mp4?${c.offKey}`; } return send(res, 200, o); }
    const i = c.playlist.items.find((x) => keyOf(x.name) === m[3]); return i ? original(req, res, path.join(c.videoDir, i.name)) : send(res, 404, { error: 'Not found' });
  }
  if (p === '/api/away') return send(res, 200, outside.away((/[?&]n=([0-9a-f]+)/.exec(req.url) || [])[1]));      // for the apps at home: how to get here from outside
  if (p === '/brand.png') return brandArt(res, req);
  if (others.route(send, res, p)) return;
  if (p === '/') return outside.page(res, 'watch.html');
  if (p === '/hls.js') return file(res, require.resolve('hls.js/dist/hls.light.min.js'), 'text/javascript', 'max-age=86400');
  if (Object.hasOwn(ART, p)) return art(res, p);
  if (p.startsWith('/font/')) return font(res, p.slice(6));
  send(res, 404, { error: 'Not found' });
}

const outside = new Public({ S, seen: (...a) => counts.seen(...a), stations: others, home: address, cfg: S.public, accounts, tmp, dataDir, send, file, art, font, pub, brand: brandArt, isArt: (p) => Object.hasOwn(ART, p), hls: (res) => file(res, require.resolve('hls.js/dist/hls.light.min.js'), 'text/javascript', 'max-age=86400'),
  get: (id) => id === 'preview' ? outer : own().find((c) => c.id === id && isPublic(c)), may: (c, req) => c === outer || mayWatch(S, c.cfg, req), unlock: (req, res, forget, who, may) => unlock(req, res, forget, who, (c) => !!c.mixer && isPublic(c) && may(c.id)), notice: (d) => { const n = S.public.notice; return n.on && n.text && (!n.until || Date.now() < n.until) && d.notice !== n.id ? { id: n.id, text: n.text } : undefined; },
  guide: (req, may) => ({ server: S.name, brand: S.brand ? `/brand.png?${S.brand}&h=400` : undefined, run: RUN, now: Date.now(), channels: [...(outer && may('preview') ? [{ ...outer.guide(), id: 'preview', locked: false, open: true }] : []), ...own().filter((c) => isPublic(c) && may(c.id)).map((c) => mayWatch(S, c.cfg, req) ? { ...c.guide(), locked: c.cfg.lock.on, open: true } : { id: c.id, name: c.cfg.name, status: c.mixer.status, adult: c.cfg.adult || undefined, locked: true, open: false, items: [{ kind: 'locked', title: 'Locked' }] })] }) });
const sure = (ok, text) => { if (!ok) throw Object.assign(new Refuse(text), { ask: true }); };
async function unlock(req, res, forget, who, only) {
  let b = JSON.parse(await readBody(req, 2000)); if (b && b.sealed) { b = sealed.open(b); if (!b) return send(res, 400, { error: 'That took too long. Try again.' }); } const c = b.channel === 'tv' ? { id: 'tv', cfg: S.tv } : byId(String(b.channel)); if (!c || only && !only(c)) return send(res, 404, { error: 'That channel was removed.' });
  const keep = (v, age) => res.setHeader('Set-Cookie', `re_${c.id}=${v}; Path=/;${age === null ? '' : ` Max-Age=${age};`} HttpOnly; SameSite=Lax`);
  if (forget) { keep('', 0); return send(res, 200, { ok: true }); }
  if (!c.cfg.lock.on) return send(res, 200, { ok: true });
  const r = await tryPin(S, c.cfg, String(b.pin), who || req.socket.remoteAddress);
  if (r.wait) return send(res, 429, { error: `Too many tries. Wait ${r.wait > 90 ? Math.ceil(r.wait / 60) + ' minutes' : r.wait + ' seconds'}.` });
  if (r.wrong) return send(res, 401, { error: 'That PIN is not right.' });
  keep(r.pass, c.id === 'tv' && S.tv.each ? null : 31536000);   // no age: gone when the app closes
  send(res, 200, { ok: true });
}

// ---- cameras are set up once, for every channel
const tests = new Map();
function testCamera(id) {
  const c = S.cameras.find((x) => x.id === id); if (!c || (tests.get(id) || {}).cam) return;
  const cam = new Camera({ link: c.link, name: c.name, w: 320, h: 180, fps: 5 }), t0 = Date.now(), t = { state: 'testing', cam }; tests.set(id, t);
  const end = (state, msg = '') => { clearInterval(tick); cam.stop(); tests.set(id, { state, msg }); };
  const tick = setInterval(() => { if (!S.cameras.includes(c)) { clearInterval(tick); cam.stop(); tests.delete(id); } else if (cam.ready) end('ready'); else if (cam.error && Date.now() - t0 > 4000 || Date.now() - t0 > 15000) end('error', cam.error || 'No picture from the camera.'); }, 300);
}
const cameras = () => S.cameras.map((c) => { const used = channels.filter((x) => x.cfg.camera === c.id), live = used.find((x) => x.camera), rest = used.find((x) => x.asleep && x.camWas), t = tests.get(c.id) || {}; return { id: c.id, name: c.name, shown: shown(c.link), usedBy: used.map((x) => x.cfg.name), state: live ? live.camera.state : t.state === 'testing' ? 'testing' : rest ? rest.camWas : t.state || 'unknown', msg: live ? live.camera.error : t.msg || '' }; });

// ---- updates from GitHub
setTimeout(() => S.cameras.forEach((c) => { if (!channels.some((x) => x.camera && x.cfg.camera === c.id)) testCamera(c.id); }), 3000);

const updater = new Updater({ cfg: S, dataDir, onRestart() { cfg.resume = Object.fromEntries(channels.map((c) => [c.id, c.resume()])); save(); quit(75); } });
setTimeout(() => { if (S.autoCheck) updater.check(); }, 30000); setInterval(() => { if (S.autoCheck) updater.check(); }, 24 * 3600e3);

// ---- the control room: only answers on this Mac
const pubState = () => ({ ...outside.state(), people: accounts.list.length, requests: accounts.asked.length, ask: S.public.ask, homeAuth: S.homeAuth === true, every: accounts.list.some((a) => a.all), notice: { ...S.public.notice, over: !!S.public.notice.until && Date.now() > S.public.notice.until }, from: own().map((c) => ({ id: c.id, public: isPublic(c), on: inOuter(c) })) });
const TABS = () => [{ id: 'home', name: 'Home', status: '', fixed: true }, { id: 'preview', name: 'Channel Previews', status: cfg.preview.clips.on ? 'live' : 'off', preview: true, fixed: true }, ...own().map((x) => ({ id: x.id, name: x.cfg.name, status: x.mixer.status, locked: x.cfg.lock.on }))];
// skipped pictures over the last ten minutes, one count a minute
const lates = []; let lateWas = 0; setInterval(() => { const n = channels.reduce((a, c) => a + c.mixer.late, 0); lates.push(Math.max(0, n - lateWas)); lateWas = n; if (lates.length > 10) lates.shift(); }, 60000).unref();
const gb = (n) => n / 1e9 < 10 ? (n / 1e9).toFixed(1) : String(Math.round(n / 1e9));
const plainName = (c) => S.hide ? `Channel ${own().indexOf(c) + 1}` : c.cfg.name;
// On Home: is the outside open, and is the address people use still right
function external(rows) {
  const ip = outside.known(), P = S.public, o = outside.state(), n = rows.filter((r) => r.ext && (r.status === 'live' || r.status === 'waiting')).length, when = (t) => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }), l = [];
  const on = o.state === 'on'; l.push({ id: 'ext', name: !P.on ? 'External service is off' : on ? 'External service is running' : o.state === 'error' ? 'External service has stopped' : 'External service is starting', text: !P.on ? 'Nobody can watch from outside' : on ? `${n} ${n === 1 ? 'channel' : 'channels'} streaming, port ${P.port}${o.reach === 'yes' ? ', answering from outside' : ''}` : o.error || 'One moment', ok: !P.on || o.state !== 'error' && o.reach !== 'other' });
  if (ip) { const old = Date.now() - outside.ipAt > 25 * 60000; l.push({ id: 'ip', name: ip, text: `Your public IP address, ${old ? 'not checked since' : 'up to date. Checked'} ${when(outside.ipAt)}`, ok: !old }); } else if (P.on) l.push({ name: 'Public IP address not found', text: 'It is looked up again every 10 minutes', ok: false });
  if (P.on && P.how === 'name' && outside.nameAt && outside.nameFor === P.name) l.push({ name: P.name, text: outside.nameOk ? `Points to your IP address. Checked ${when(outside.nameAt)}` : `Points to another address. Checked ${when(outside.nameAt)}`, ok: outside.nameOk });
  return l;
}
// all: for the console, which has the preview people outside see as a channel of its own
function overview(all) {
  const now = Date.now(), problems = [], say = (text, more, act, label, plain) => problems.push({ text: S.hide && plain || text, more: S.hide && plain ? '' : more, act, label }), hush = (r, now, next, info) => { if (S.hide) { if (now !== null) r.now = now; if (next !== null) r.next = next; if (info !== undefined) r.info = info; } return r; };   // hush: with names hidden, say only what kind of thing is on
  const both = all && outer, rows = (both ? channels.flatMap((c) => c.preview ? [c, outer] : [c]) : channels).map((c) => {
    const m = c.mixer, r = { id: c.id, name: c === outer ? 'External preview' : c.preview ? both ? 'Internal preview' : 'Channel Previews' : plainName(c), status: m.status, spatial: c.spatial, viewers: c.inside, isPublic: !c.preview && S.public.on && isPublic(c), ext: S.public.on && (c.preview ? both ? c === outer : !!outer : isPublic(c)), int: c !== outer, locked: c.cfg.lock.on, now: '', info: '', done: null, next: '', nextInfo: '' }, mins = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} seconds` : s < 3600 ? `${Math.round(s / 60)} minute${Math.round(s / 60) === 1 ? '' : 's'}` : `${Math.floor(s / 3600)} hr ${Math.round(s % 3600 / 60)} min`; };
    if (c.preview) { const a = c.clips.about, k = c.clips, x = k.now; r.now = a ? a.channel ? `${a.title} on ${a.channel}` : a.title : !k.used().length ? 'Waiting for a channel that is on air' : c.asleep && !all ? 'Ready when someone watches' : 'Starting'; if (x && !c.asleep) r.end = now + (x.len - k.n) / fps * 1000; if (x) { r.done = Math.min(1, k.n / x.len); r.info = `${mins((x.len - k.n) / fps * 1000)} left`; } r.next = `Clips from ${k.used().length} ${k.used().length === 1 ? 'channel' : 'channels'}`; const u = m.music; r.nextInfo = u ? `Music: ${u.station.name}` : ''; if (u && u.state === 'error') say(`${u.station.name} is not playing.`, 'Channel Previews has no sound.', { go: 'preview', at: 'sound' }, 'Pick another'); if (S.hide) r.nextInfo = u ? 'Music' : ''; return hush(r, x ? 'Playing' : null, null); }
    const p = c.playlist, bad = c.cfg.plays !== 'pictures' ? p.items.filter((i) => i.bad) : []; if (bad.length) say(`${bad.length === 1 ? 'One video' : bad.length + ' videos'} on ${c.cfg.name} can't be played.`, `${bad.slice(0, 3).map((b) => b.name).join(', ')}${bad.length > 3 ? ' and more' : ''} ${bad.length === 1 ? 'is' : 'are'} skipped.`, { go: c.id }, 'Show it', `${bad.length === 1 ? 'One video' : bad.length + ' videos'} can't be played.`);
    if (c.camera && c.camera.state === 'error') say(`${c.camera.name} has no picture.`, `${c.camera.error || ''} It is the camera for ${c.cfg.name}.`, { type: 'selectCamera', ch: c.id, id: c.cfg.camera }, 'Try again', 'A camera has no picture.');
    if (m.status === 'off') { r.now = c.main.playable.length ? 'Stopped' : c.cfg.plays === 'pictures' ? 'No pictures yet' : 'No videos yet'; return r; }
    if (m.status === 'paused') { r.now = 'Paused'; r.info = p.cur ? p.title(p.cur) : ''; return hush(r, null, null, ''); }
    if (c.showing === 'camera') { r.now = c.camera ? c.camera.name : 'Live camera'; r.info = 'Live'; return hush(r, 'Live camera', null); }
    if (c.showing === 'pictures') { const o = c.cfg.pictures; r.now = o.title || 'Pictures'; r.info = `A new picture every ${o.seconds === 60 ? 'minute' : o.seconds + ' seconds'}`; r.next = `${c.slides.files.length.toLocaleString('en-US')} pictures`; r.nextInfo = o.shuffle ? 'Shuffled' : 'In order'; return hush(r, 'Pictures', null); }
    const plan = p.schedule(now, now + 60 * 864e5, 6), vids = plan.filter((x) => x.kind === 'video'), at = (t) => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (p.wait) { r.status = 'waiting'; r.end = p.wait.until; r.ad = !!p.ad; r.now = 'Up next screen'; r.info = `${mins(p.wait.until - now)} until the next video`; r.done = (now - p.wait.from) / Math.max(1, p.wait.until - p.wait.from); if (vids[0]) { r.next = p.title(vids[0].name); r.nextInfo = at(p.wait.until); } }
    else if (vids[0]) { r.end = vids[0].end; r.now = p.title(vids[0].name); r.info = `${mins(vids[0].end - now)} left`; r.done = (now - vids[0].start) / Math.max(1, vids[0].end - vids[0].start); if (vids[1]) { r.next = p.title(vids[1].name); r.nextInfo = at(vids[1].start); } }
    return hush(r, p.wait ? 'Waiting' : vids[0] ? 'Playing' : null, r.next && 'Next video');
  });
  if (!cfg.preview.clips.on) rows.unshift({ id: 'preview', name: 'Channel Previews', status: 'off', viewers: 0, now: 'Turned off', info: '', done: null, next: '', nextInfo: '' });
  const free = space.free;
  const late = lates.reduce((a, b) => a + b, 0), cams = cameras(), good = cams.filter((x) => x.state === 'ready').length, st = addressState(), here = address(), up = (now - began) / 60000, score = scores.summary(cfg.channels.find((c) => c.tickerOn) || cfg.channels[0]), tick = cfg.channels.some((c) => c.tickerOn);
  if (macInfo.power === 'battery') say('This Mac is on battery.', `${macInfo.battery}% left. Plug it in, or the channels stop when it runs out.`);
  if (st === 'bad') say('The web address is not answering.', here, { go: 'server', at: 'home' }, 'Server settings'); if (free !== null && free < 10e9) say('The disk is nearly full.', `${gb(free)} GB free.`); if (late > 300) say('This Mac is not keeping up.', `${late.toLocaleString('en-US')} pictures skipped in ten minutes. Stop a channel or close other apps.`);
  const u = updater.state();
  // people with an account: who is signed in, on what, and what they have on
  const who = accounts.list.flatMap((a) => a.devices.filter(() => !accounts.why(a)).map((d) => { const on = accounts.on(d), c = on === 'outside' ? null : on && byId(on), g = on && (c || outer) && (c || outer).guide().items[0]; return { name: a.name, user: a.user, device: d.name + (d.home ? ', at home' : ''), home: !!d.home, used: d.used, ch: on === 'outside' ? 'preview' : c ? c.id : '', on: on === 'outside' ? 'Channel Previews' : c ? plainName(c) : '', title: S.hide || !g ? '' : g.kind === 'preview' ? g.now || '' : g.title }; })).sort((a, b) => !!b.on - !!a.on || b.used - a.used);
  for (const r of rows) r.out = who.filter((x) => x.ch === (r.id === 'outside' ? 'preview' : both && r.id === 'preview' ? '' : r.id) && !x.home).length;
  return { rows, problems, who, inside: rows.reduce((a, r) => a + r.viewers, 0), outside: rows.reduce((a, r) => a + r.out, 0), accounts: accounts.list.length, hide: S.hide, on: own().filter((c) => c.mixer.status === 'live').length, of: own().length, screens: { mac, lock: macInfo.lock, ...S.night },
    facts: [{ id: 'web', name: 'Watch at ' + here.replace(/^https?:\/\//, ''), text: st === 'bad' ? 'Not answering' : S.webHome !== 'watch' ? 'Only the app can watch, not web browsers' : `Working, ${((n) => n === 1 ? '1 watching' : n + ' watching')(rows.reduce((a, r) => a + r.viewers + r.out, 0))}`, ok: st !== 'bad' },
      ...external(rows),
      ...(crashes().slice(-1).filter((t) => Date.now() - t < 86400000).map((t) => ({ name: 'Started itself again', text: 'After a problem, ' + new Date(t).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }), ok: false }))),
      ...(macInfo.power ? [{ name: 'Staying awake', text: macInfo.power === 'plugged' ? 'Plugged in. Leave the lid open.' : 'On battery', ok: macInfo.power === 'plugged' }] : []),
      { name: 'Keeping up', text: late ? `${late.toLocaleString('en-US')} pictures skipped in ten minutes` : 'No skipped pictures', ok: late <= 300 }, { name: `${channels.filter((c) => !c.asleep).length} of ${channels.length} ${channels.length === 1 ? 'channel' : 'channels'} making pictures`, text: 'Channels rest until someone watches', ok: true }, ...(free !== null ? [{ name: `${gb(free)} GB free`, text: 'On the disk with your videos', ok: free > 10e9 }] : []),
      ...(cams.length ? [{ name: 'Cameras', text: `${good} of ${cams.length} connected`, ok: good === cams.length || !cams.some((x) => x.state === 'error') }] : []), ...(tick ? [{ name: 'Sports scores', text: score.state === 'down' ? 'ESPN is not answering' : score.state === 'loading' ? 'Getting scores' : 'Up to date', ok: score.state !== 'down' }] : []),
      { name: 'Running for ' + (up < 60 ? Math.floor(up) + ' min' : up < 1440 ? Math.floor(up / 60) + ' hr' : Math.floor(up / 1440) + (up < 2880 ? ' day' : ' days')), text: `Version ${u.version}${u.found ? `, ${u.found.version} is ready` : ''}`, ok: !u.found }] };
}
const state = (id) => {
  if (id === 'accounts') return { ...state(own()[0].id), ch: 'accounts', name: 'Accounts', plays: 'accounts', notice: '', accounts: accounts.state((x) => x === 'outside' ? 'Preview' : (byId(x) || { cfg: { name: 'a channel' } }).cfg.name) };
  if (id === 'server') return { ...state(own()[0].id), ch: 'server', name: 'Server settings', plays: 'server', notice: '' };
  if (id === 'home') return { ...state(own()[0].id), ch: 'home', name: 'Home', plays: 'home', notice: '', tabs: TABS().map((t) => t.fixed ? t : { ...t, name: plainName(byId(t.id)) }), home: overview() };
  if (id === 'preview') {
    const c = cfg.preview, { on, seconds, place, next, lineup, list } = c.clips, ch = extra(), m = ch && ch.mixer;
    return { ...state(own()[0].id), ch: 'preview', name: 'Channel Previews', plays: 'preview', status: m ? m.status : 'off', program: 'main', mix: 0, fading: false, fadeTo: null, notice: '', upNext: null, videos: [], playing: null, camera: null, cameraState: null, lock: { on: false, hasPin: false }, onAirSeconds: m ? Math.floor(m.onAirFrames / fps) : 0, viewers: ch ? ch.watching() : 0, late: m ? m.late : 0,
      between: c.between, messageOn: c.messageOn, messages: c.messages, speed: c.speed, tickerOn: c.tickerOn, tickerSpeed: c.tickerSpeed, sports: c.sports.map((s) => ({ ...s, label: LABEL[s.id] })), lacrosse: c.lacrosse, scores: scores.summary(c),
      music: { ...c.clips.music, kinds: Object.entries(KINDS).map(([k, v]) => [k, v[0]]), state: m && m.music ? m.music.state : '', error: m && m.music ? m.music.error : '' },
      clips: { on, seconds, place, next, lineup, list, guide: cfg.preview.name, title: cfg.preview.clips.title, now: ch ? ch.clips.about : null, from: own().map((c) => ({ id: c.id, spatial: c.spatial, name: c.cfg.name, on: inPreview(c), isPublic: isPublic(c), out: inOuter(c), locked: c.cfg.lock.on, status: c.mixer.status })) } };
  }
  const ch = own().find((c) => c.id === id) || own()[0], c = ch.cfg, m = ch.mixer, cam = ch.camera, p = ch.playlist, cur = p.item, plan = m.status === 'live' && ch.showing === 'videos' ? p.schedule(Date.now(), Date.now() + 48 * 3600e3) : [], later = new Map(), a = addresses(), here = address();
  plan.forEach((x, i) => { if (x.kind === 'video' && (i || p.wait) && !later.has(x.name)) later.set(x.name, x.start); });
  return {
    ch: ch.id, pub: pubState(), isPublic: c.public === true, outPreview: inOuter(ch), adult: c.adult === true, inPreview: inPreview(ch), space: c.space, ads: c.ads, adOn: !!p.ad, lock: { on: c.lock.on, hasPin: !!c.lock.hash }, upNext: p.wait && { title: p.title(p.wait.name), at: p.wait.until, from: p.wait.from }, tabs: TABS(), between: c.between, full: own().length >= MOST, only: own().length < 2, mac,
    server: { name: S.name, brand: S.brand, brandAlways: S.brandAlways, picture: H, ads: { folder: S.ads && tilde(S.ads), state: ads.state, n: ads.good.length, seconds: Math.round(ads.good.reduce((a, i) => a + i.seconds, 0)), bad: ads.items.size - ads.good.length }, web: S.webHome, ask: S.askHome !== false, findable: S.findable, startOnAir: S.startOnAir, autoCheck: S.autoCheck, tv: { on: S.tv.lock.on, hasPin: !!S.tv.lock.hash, each: S.tv.each }, address: here, addressAuto: !S.address, addressState: addressState(), network: a.length > 0, others: a.filter((x) => x !== here), cameras: cameras(), site: { on: S.site.on, folder: S.site.folder.replace(os.homedir() + '/', '~/'), port: S.site.port, host: new URL(here).hostname, url: siteUrl(), state: siteState(), error: siteError, storage: S.site.storage, saves: S.site.saves && fs.existsSync(S.site.saves) ? tilde(S.site.saves) : '', back: !!S.site.kept && fs.existsSync(S.site.kept), keeping, note: siteNote, helper: hasHelper(S.site.folder), helperError: site.helper ? site.helper.error : '' } }, update: updater.state(),
    name: c.name, plays: c.plays, status: m.status, program: m.program === 'videos' ? 'main' : m.program, mix: m.mix, fading: !!m.fade, fadeTo: m.fade ? (m.fade.end ? 'camera' : 'main') : null, fadeSeconds: c.fadeSeconds, notice: m.notice, onAirSeconds: Math.floor(m.onAirFrames / fps), viewers: ch.watching(), late: m.late,
    folder: ch.videoDir, shuffle: c.shuffle.on, playing: p.cur, playingTitle: p.cur && p.title(p.cur), elapsed: p.played / fps, length: cur && p.cur ? cur.seconds : 0, videos: (c.shuffle.on && later.size ? [...p.items].sort((a, b) => { const k = (x) => x.name === p.cur && !p.wait ? 0 : later.get(x.name) || 9e15; return k(a) - k(b); }) : p.items).map(({ name, seconds, bad, rate }) => ({ name, seconds, bad, rate: c.plays === 'spatial' && rate ? Math.round(rate) : undefined, title: p.title(name), named: !!c.titles[name], about: p.about(name), at: later.get(name) })),
    pictures: { ...c.pictures, folders: c.pictures.folders.map((f) => ({ path: f, note: ch.slides.notes[f] || 'Looking for pictures' })), count: ch.slides.files.length, current: ch.slides.cur && path.basename(ch.slides.cur) },
    camera: c.camera, cameraState: cam ? cam.state : null, cameraError: cam ? cam.error : '', cameraSound: c.cameraSound, onDrop: c.onDrop,
    messageOn: c.messageOn, messages: c.messages, speed: c.speed, tickerOn: c.tickerOn, tickerSpeed: c.tickerSpeed, sports: c.sports.map((s) => ({ ...s, label: LABEL[s.id] })), lacrosse: c.lacrosse, scores: scores.summary(c), offLook: c.offLook, offText: c.offText, hasOffImage: fs.existsSync(ch.image)
  };
};
const pick = (v, list) => { if (!list.includes(v)) throw new Refuse('That choice is not available.'); return v; };
const mainWord = (c) => c.cfg.plays === 'pictures' ? 'pictures' : 'videos';
const tilde = (f) => f.startsWith(os.homedir() + path.sep) ? '~' + f.slice(os.homedir().length) : f, size = (n) => n < 1e6 ? Math.max(1, Math.round(n / 1000)) + ' KB' : n < 1e9 ? (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB' : (n / 1e9).toFixed(1) + ' GB'; let siteNote = null;
const realFolder = (f) => {
  f = String(f || '').trim().replace(/^~(?=\/|$)/, os.homedir()); if (f.length > 1) f = f.replace(/\/+$/, '');
  if (!path.isAbsolute(f)) throw new Refuse('Type the whole path, starting with / or ~.'); let st; try { st = fs.statSync(f); } catch { throw new Refuse('That folder was not found.'); } if (!st.isDirectory()) throw new Refuse('That is not a folder.'); return f;
};
const addFolder = (c, f) => {
  f = realFolder(f);
  if (!c.cfg.pictures.folders.includes(f)) { if (c.cfg.pictures.folders.length >= 50) throw new Refuse('That is the most folders one channel can use.'); c.cfg.pictures.folders.push(f); }
};
// each action gets the channel it was pressed on, and what was sent
// the Mac's own folder window
const askFolder = (prompt) => new Promise((ok, no) => { if (!mac) return no(new Refuse('Type the folder path instead.')); execFile('osascript', ['-e', 'activate', '-e', 'set r to ""', '-e', `repeat with f in (choose folder with prompt "${prompt}" with multiple selections allowed)`, '-e', 'set r to r & POSIX path of f & linefeed', '-e', 'end repeat', '-e', 'return r'], { timeout: 300000 }, (e, o) => ok(e ? [] : o.split('\n').filter(Boolean))); });
const actions = {
  start(c) { const m = c.mixer; if (m.status === 'off' && !c.main.playable.length) { if (!(c.camera && c.camera.ready)) throw new Refuse(`Add ${mainWord(c)} or a camera first.`); m.mix = 1; } m.notice = ''; m.start(); },
  pause(c) { c.mixer.pause(); }, stop(c) { c.mixer.stop(); c.mixer.notice = ''; },
  play(c, { name }) { const m = c.mixer; if (c.cfg.plays === 'pictures') throw new Refuse('This channel is playing pictures.'); if (!c.playlist.playable.some((i) => i.name === name)) throw new Refuse('That video can\'t be played.'); if (c.onCamera) throw new Refuse('Fade back to the videos first.'); c.playlist.play(name); if (m.status === 'off') m.onAirFrames = 0; m.status = 'live'; },
  move(c, { name, by }) { c.playlist.move(name, by < 0 ? -1 : 1); }, remove(c, { name }) { c.playlist.remove(name); delete c.cfg.titles[name]; delete c.cfg.about[name]; },
  title(c, { name, text, about }) { if (!c.playlist.items.some((i) => i.name === name)) throw new Refuse('That video was removed.'); const t = str(text, 100).trim(); if (t && t !== path.parse(name).name) c.cfg.titles[name] = t; else delete c.cfg.titles[name]; if (about !== undefined) { const a = str(about, 600).trim(); if (a) c.cfg.about[name] = a; else delete c.cfg.about[name]; } },
  fade(c) {
    if (c.spatial) throw new Refuse('Spatial channels play videos only.');
    const m = c.mixer; if (m.status !== 'live') throw new Refuse('Press Start first.'); if (m.fade) return;
    const to = m.mix >= 1 ? 'videos' : 'camera';
    if (to === 'camera' && !(c.camera && c.camera.ready)) throw new Refuse('The camera isn\'t connected yet.'); if (to === 'videos' && !c.main.playable.length) throw new Refuse(`There are no ${mainWord(c)} to go back to.`);
    m.notice = ''; m.startFade(to, c.cfg.fadeSeconds);
  },
  fadeSeconds(c, { value }) { c.cfg.fadeSeconds = pick(value, [0, 1, 2, 3]); },
  selectCamera(c, { id, sure: yes }) { if (c.spatial && id) throw new Refuse('Spatial channels play videos only.'); if (c.onCamera) throw new Refuse(`Fade back to the ${mainWord(c)} before changing cameras.`); if (id && !S.cameras.some((x) => x.id === id)) throw new Refuse('That camera was removed.'); if (id && isPublic(c)) sure(yes, 'This channel is public. People outside your home will see this camera when you fade to it.'); c.useCamera(id || null); },
  cameraSound(c, { value }) { c.cfg.cameraSound = !!value; }, onDrop(c, { value }) { c.cfg.onDrop = pick(value, ['videos', 'image']); },
  // text
  messageOn(c, { value }) { c.cfg.messageOn = !!value; }, speed(c, { value }) { c.cfg.speed = pick(value, ['Slow', 'Normal', 'Fast']); },
  messageAdd(c, { text, only }) { const t = str(text, 300).trim(), l = c.cfg.messages; if (!t) throw new Refuse('Type a message first.'); let m = l.find((x) => x.text === t); if (!m) { if (l.length >= 30) throw new Refuse('Remove a message first.'); m = { id: 'm' + Date.now().toString(36), text: t }; l.push(m); } if (only) { l.forEach((x) => { x.on = false; }); c.cfg.messageOn = true; } m.on = true; c.drawMessages(); },
  messageUse(c, { id, value }) { const m = c.cfg.messages.find((x) => x.id === id); if (m) m.on = !!value; c.drawMessages(); }, messageRemove(c, { id }) { c.cfg.messages = c.cfg.messages.filter((x) => x.id !== id); c.drawMessages(); },
  tickerSpeed(c, { value }) { c.cfg.tickerSpeed = pick(value, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]); },
  tickerOn(c, { value }) { c.cfg.tickerOn = !!value; if (value) scores.refresh(); },
  sport(c, { id, key, value }) { const s = c.cfg.sports.find((x) => x.id === id); if (!s) throw new Refuse('Unknown sport.'); s[pick(key, ['on', 'live', 'next', 'final'])] = !!value; c.drawScores(); if (key === 'on' && value) scores.refresh(); },
  sportMove(c, { id, by }) { const l = c.cfg.sports, i = l.findIndex((x) => x.id === id), j = i + (by < 0 ? -1 : 1); if (i < 0 || j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; c.drawScores(); },
  lacrosse(c, { key, value }) { c.cfg.lacrosse[pick(key, ['nll', 'pll', 'college'])] = !!value; c.drawScores(); scores.refresh(); },
  // channel settings
  name(c, { text }) { c.cfg.name = str(text, 60).trim() || 'Channel'; }, offText(c, { text }) { c.cfg.offText = str(text, 80); return c.drawOff(); }, offLook(c, { value }) { c.cfg.offLook = pick(value, ['bars', 'image']); return c.drawOff(); },
  plays(c, { value }) { c.setPlays(pick(value, ['videos', 'pictures', 'spatial'])); runOuter(); },
  pictures(c, { key, value }) { const o = c.cfg.pictures; if (key === 'seconds') o.seconds = pick(value, [5, 10, 30, 60]); else if (key === 'title') o.title = str(value, 100).trim(); else { o[pick(key, ['inside', 'shuffle'])] = !!value; if (key === 'shuffle') c.slides.queue = []; else return c.slides.scan(); } },
  folderAdd(c, { path: f }) { addFolder(c, f); return c.slides.scan(); }, folderRemove(c, { path: f }) { c.cfg.pictures.folders = c.cfg.pictures.folders.filter((x) => x !== f); return c.slides.scan(); },
  async folderPick(c) { for (const f of await askFolder('Choose one or more picture folders')) addFolder(c, f); return c.slides.scan(); },
  ads(c, { key, value }) { if (pick(key, ['on', 'minutes', 'every']) === 'on') c.cfg.ads.on = !!value; else if (key === 'every') c.cfg.ads.every = pick(value, [0, 1, 2, 3, 5, 10, 15]); else c.cfg.ads.minutes = pick(value, [1, 2, 3, 4, 5]); if (c.playlist.wait) c.playlist.wait.full = false; },
  adsFolder(c, { path: f }) { return adsFolder(String(f || '')); }, async adsPick() { const [f] = await askFolder('Choose the folder with your commercials'); if (f) adsFolder(f); }, adsOff() { S.ads = ''; ads.use(''); channels.forEach((c) => c.playlist && c.playlist.adStop()); },
  async space(c, { key, value }) { if (pick(key, ['on', 'minutes']) === 'on') c.cfg.space.on = !!value; else c.cfg.space.minutes = pick(value, [5, 10, 15, 30, 60]); c.playlist.respace(); },
  shuffle(c, { value }) { c.playlist.shuffle(value); },
  public(c, { value, sure: yes }) { if (value && c.spatial) throw new Refuse('The spatial channel only plays at home.'); if (value && c.cfg.camera) sure(yes, 'This channel has a camera. People outside your home will see it when you fade to it.'); c.cfg.public = !!value; delete S.public.pick[c.id]; runOuter(); },
  outPreview(c, { id, value }) { const x = own().find((y) => y.id === (id || c.id)); if (!x || !isPublic(x)) throw new Refuse('Make the channel public first.'); S.public.pick[x.id] = !!value; runOuter(); },
  adult(c, { value }) { c.cfg.adult = !!value; if (value) { delete cfg.preview.clips.pick[c.id]; delete S.public.pick[c.id]; } runOuter(); },
  lockOn(c, { value }) { if (value && !c.cfg.lock.hash) throw new Refuse('Pick a 4-digit PIN first.'); c.cfg.lock.on = !!value; if (value) delete cfg.preview.clips.pick[c.id]; },
  async lockPin(c, { pin }) { pin = String(pin || '').trim(); if (!okPin(pin)) throw new Refuse('The PIN needs to be 4 digits.'); await setPin(c.cfg.lock, pin); if (!c.cfg.lock.on) delete cfg.preview.clips.pick[c.id]; c.cfg.lock.on = true; },
  lockAgain(c) { newPass(c.cfg.lock); },
  between(c, { key, value }) { if (pick(key, ['kind', 'seconds']) === 'kind') c.cfg.between.kind = pick(value, ['cut', 'dissolve', 'black', 'slide', 'wipe']); else c.cfg.between.seconds = pick(value, [0.5, 1, 2, 3]); },
  // music on the preview channel
  async music(c, { key, value, station }) {
    const o = cfg.preview.clips.music, find = async () => { let l; try { l = await stations({ kind: o.kind }); } catch { throw new Refuse('The list of stations can\'t be reached right now. Try again in a moment.'); } if (!l.length) throw new Refuse('No stations found for that. Pick another kind.'); o.station = l[0]; o.auto = true; return l.slice(0, 6); };
    if (key === 'on') { o.on = !!value; if (o.on && !o.station) { try { return runMusic(await find()); } catch (e) { o.on = false; throw e; } } return runMusic(); }
    if (key === 'kind') { o.kind = pick(value, Object.keys(KINDS)); return runMusic(await find()); }
    if (key === 'volume') { o.volume = pick(value, [0.25, 0.5, 1]); return; }
    if (key === 'station') { const url = String(station && station.url || '').trim(); let u; try { u = new URL(url); } catch {} if (!u || !/^https?:$/.test(u.protocol)) throw new Refuse('Paste a link that starts with http:// or https://.'); o.station = { id: str(station.id, 60), name: str(station.name, 80).trim() || u.hostname, url: u.href.slice(0, 1000), from: str(station.from, 60) }; o.auto = false; o.on = true; return runMusic(); }
    throw new Refuse('Unknown button.');
  },
  // home
  startAll() { for (const c of own()) if (c.mixer.status !== 'live' && c.main.playable.length) { c.mixer.notice = ''; c.mixer.start(); } }, stopAll() { for (const c of own()) { c.mixer.stop(); c.mixer.notice = ''; } },
  async screensOff() { if (!mac) throw new Refuse('This works on a Mac.'); setTimeout(() => night.now(), 1500); }, lockSettings() { return lockSettings(); },
  night(c, { key, value }) { const o = S.night; if (key === 'idle') o.idle = pick(value, [0, 5, 15, 30, 60]); else if (key === 'nightly') o.nightly = !!value; else if (key === 'at') { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Refuse('Pick a time.'); o.at = value; } night.night = undefined; night.done = false; },
  // channels: the order of the tabs is the order of the guide
  moveChannel(c, { to }) { const l = cfg.channels, i = l.indexOf(c.cfg); to = Math.max(0, Math.min(l.length - 1, Math.round(+to) || 0)); l.splice(to, 0, ...l.splice(i, 1)); channels.sort((a, b) => l.indexOf(a.cfg) - l.indexOf(b.cfg)); },   // Preview is not in the list, so it stays first
  preview(c, { key, value, id }) {
    const o = cfg.preview.clips; if (key === 'seconds') o.seconds = pick(value, [30, 60, 120, 180]); else if (key === 'list') o.list = pick(value, [60, 120, 180, 300]); else if (key === 'place') { o.place = pick(value, ['large', 'top', 'bottom', 'glass']); if (extra() && extra().clips.now && extra().clips.now.ch) extra().clips.label(); } else if (key === 'guide') cfg.preview.name = str(value, 60).trim() || 'Preview'; else if (key === 'title') o.title = str(value, 100).trim();
    else if (key === 'from') { if (own().some((x) => x.id === id)) o.pick[id] = !!value; }
    else { o[pick(key, ['on', 'next', 'lineup'])] = !!value; if (key === 'on') { runPreview(o.on); runOuter(); } else if (key === 'next' && extra() && extra().clips.now && extra().clips.now.ch) extra().clips.label(); }
  },
  addChannel(c) {
    if (own().length >= MOST) throw new Refuse(`${MOST} channels is the most for now.`);
    const names = new Set(cfg.channels.map((x) => x.name)); let n = own().length + 1; while (names.has('Channel ' + n) || fs.existsSync(path.join(videoDir, 'Channel ' + n))) n++;
    const { id, name, folder, order, hidden, titles, about, space, pictures, resume, lock, shuffle, public: p_, adult, ...same } = structuredClone(c.cfg), made = newChannel({ ...same, name: 'Channel ' + n, folder: 'Channel ' + n });
    made.pictures = { ...pictures, folders: [], title: '' }; if (fs.existsSync(c.image)) fs.copyFileSync(c.image, path.join(dataDir, 'off-air-' + made.id));
    cfg.channels.push(made); return open(made).id;
  },
  // its videos go to the Trash first: if that does not work, the channel stays
  async removeChannel(c) {
    if (own().length < 2) throw new Refuse('Keep at least one channel.'); if (c.leaving) throw new Refuse('That channel is being removed.'); c.leaving = true;
    try { await files.takeAway(files.videosIn(c.videoDir), mac); } catch (e) { console.error(e); c.leaving = false; throw new Refuse('The videos could not be moved to the Trash, so the channel was kept.'); }
    if (c.cfg.folder) files.tidy(c.videoDir); delete cfg.preview.clips.pick[c.id]; delete S.public.pick[c.id]; c.close(); channels.splice(channels.indexOf(c), 1); counts.drop(c.id); cfg.channels = cfg.channels.filter((x) => x.id !== c.id); fs.rmSync(c.image, { force: true }); runOuter(); return own()[0].id;
  },
  // back to how it was on the first day. The server restarts by itself
  reset(c, { word }) {
    if (word !== 'RESET') throw new Refuse('Type RESET to go ahead.'); forget(); accounts.forget(); health.forget(); counts.forget(); ads.forget(); outside.stop(); if (outer) outer.close(); outer = null;
    setTimeout(() => { const all = channels.splice(0); all.forEach((x) => x.close()); try { files.wipe({ videoDir, dataDir, cfg }); } catch (e) { console.error(e); } quit(75); }, 500);
  },
  hide(c, { value }) { S.hide = !!value; },
  // The console in a window of its own. If it is open already, it comes to the front
  async consoleWindow() {
    if (!mac) throw new Refuse('This works on a Mac.'); if (wall.raise()) return; if (consoleAt && Date.now() - consoleAt < 5000) return; consoleAt = Date.now();
    const p = spawn('/usr/bin/osascript', ['-l', 'JavaScript', path.join(__dirname, 'lib', 'window.jxa'), `http://localhost:${CONTROL}/console?window=1`, pub('icon.png')], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] }); let err = '', gone = false; p.stderr.on('data', (b) => { err = (err + b).slice(-300); }); p.on('error', (e) => { err = e.message; gone = true; }); p.on('exit', () => { gone = true; }); p.unref(); p.stderr.unref();
    for (let i = 0; i < 20 && !gone; i++) await new Promise((r) => setTimeout(r, 100)); if (gone) { consoleAt = 0; console.error('The console window: ' + err.trim()); throw new Refuse('The console window could not be opened.'); }
  },
  // watching from outside, and who may
  async publicOn(c, { value }) { S.public.on = !!value; runOuter(); if (value) outside.start(); else outside.stop(); },
  async publicSet(c, { key, value }) {
    const o = S.public; if (key === 'quality') { o.quality = pick(value, ['small', 'normal', 'best']); return; } if (key === 'again') { if (o.on) await outside.mind(); return; }
    if (key === 'app') { const l = askpage.link(value); if (l === null) throw new Refuse('Use a link that starts with testflight.apple.com or apps.apple.com.'); o.app = l; return; }
    if (key === 'how') { if (pick(value, ['ip', 'name']) === 'name' && !o.name) throw new Refuse('Type the DNS name first.'); o.how = value; }
    else if (key === 'name') { const n = String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, ''); if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(n)) throw new Refuse('Type a name like tv.example.com.'); o.name = n; o.how = 'name'; }
    else if (key === 'port') { const n = Math.round(+value); if (!(n >= 1024 && n <= 65535)) throw new Refuse('Use a number from 1024 to 65535.'); if ([port, CONTROL, S.site.port].includes(n)) throw new Refuse(`${n} is already used by Rabbit Ears. Pick another number.`); o.port = n; }
    else throw new Refuse('Unknown button.'); if (o.on) outside.start();
  },
  async acctAdd(c, b) { await accounts.add(b); }, acctEdit(c, { id, name, user, email }) { accounts.edit(id, { name, user, email }); }, async acctWord(c, { id, word }) { await accounts.word(id, word); }, acctTime(c, { id, days }) { accounts.time(id, days); }, acctMost(c, { id, value }) { accounts.limit(id, value); },
  acctOff(c, { id, value }) { accounts.off(id, value); }, acctSignOut(c, { id, device }) { accounts.signOut(id, device); }, acctRemove(c, { id }) { accounts.remove(id); },
  acctPick(c, { id, channels, preview, all }) { accounts.pick(id, { channels, preview, all }); }, acctApprove(c, b) { accounts.approve(b.id, b); }, acctDecline(c, { id }) { accounts.decline(id); }, acctOutAll() { accounts.outAll(); }, acctAsk(c, { home, value }) { if (home) S.askHome = !!value; else S.public.ask = !!value; },
  // a message everyone outside sees once, the next time they open it
  acctNotice(c, { on, text, hours }) { const n = S.public.notice; if (!on) { n.on = false; return; } const t = String(text ?? '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim().slice(0, 600); if (!t) throw new Refuse('Type the message first.'); const h = pick(hours, [0, 4, 24, 72, 168]); Object.assign(n, { on: true, text: t, id: Date.now().toString(36), until: h ? Date.now() + h * 3600e3 : 0 }); },
  picture(c, { value }) { const h = pick(value, [720, 1080]); S.picture = 'mine'; if (h === H) { S.height = h; return; } S.height = h; cfg.resume = Object.fromEntries(channels.map((x) => [x.id, x.resume()])); setTimeout(() => { save(); quit(75); }, 400); },
  // server settings
  addCamera(c, { link, name }) {
    if (!parseLink(link)) throw new Refuse('That link should start with rtsps:// or rtsp://. Copy the whole link from UniFi Protect.'); if (S.cameras.length >= 20) throw new Refuse('Remove a camera first.');
    const x = { id: 'c' + Date.now().toString(36), name: str(name, 60).trim() || 'Camera ' + (S.cameras.length + 1), link: String(link).trim() }; S.cameras.push(x);
    if (!c.cfg.camera && !c.onCamera) { c.useCamera(x.id); if (!c.camera) testCamera(x.id); } else testCamera(x.id);
  },
  testCamera(c, { id }) { const used = channels.find((x) => x.cfg.camera === id); if (used && !used.asleep) { if (!used.onCamera) used.useCamera(id); } else testCamera(id); },
  removeCamera(c, { id }) { const used = channels.filter((x) => x.cfg.camera === id); if (used.some((x) => x.onCamera)) throw new Refuse(`That camera is on air on ${used.find((x) => x.onCamera).cfg.name}. Fade away from it first.`); S.cameras = S.cameras.filter((x) => x.id !== id); used.forEach((x) => x.useCamera(null)); },
  serverName(c, { text }) { S.name = str(text, 60).trim() || 'Rabbit Ears'; announce(); },
  brandAlways(c, { value }) { S.brandAlways = !!value; setAlways(S.brandAlways); },
  brandOff() { S.brand = ''; setBrand(); fs.rmSync(brandFile, { force: true }); redraw(); },
  async address(c, { value }) {
    if (!String(value || '').trim()) { S.address = ''; if (port !== WATCH) { await openPort(WATCH); announce(); } }
    else {
      const { url, p } = readAddress(value);
      if (p !== port) { try { await openPort(p, true); } catch (e) { throw new Refuse(e.code === 'EADDRINUSE' ? `Something else on this Mac is using ${p}. Try ${p + 1}.` : 'That address could not be opened.'); } announce(); }
      S.address = addresses()[0] === url && port === WATCH ? '' : url;
    }
    await checkAddress();
  },
  async siteOn(c, { value }) { if (!value) { S.site.on = false; site.close(); return; } if (!S.site.folder) throw new Refuse('Browse to your website folder first.'); await openSite(S.site.port); S.site.on = true; },
  siteStorage(c, { value }) { if (value && !hasHelper(S.site.folder)) throw new Refuse('This website has no rabbit-ears.js file, so it has nothing to save with.'); S.site.storage = !!value; site.dir = S.site.folder; site.store(S.site.storage); if (value && S.site.on) return site.helper.get(); },
  async siteExport(c, { to }) {
    const dir = needSaves(); if (!to) { [to] = await askFolder('Choose where to put the backup'); if (!to) return; } to = realFolder(to); if ((to + path.sep).startsWith(dir + path.sep)) throw new Refuse('Pick a folder outside the one being backed up.');
    await one('export', async () => { let work; try { work = await site.quiet(() => keep.snap(dir, dataDir)); const r = await keep.pack(work, dir, to); siteNote = { at: Date.now(), text: `Backup made: ${path.basename(r.file)}, ${r.files} file${r.files === 1 ? '' : 's'}, ${size(r.bytes)}. It is in ${tilde(path.dirname(r.file))}.` }; } finally { if (work) fs.rmSync(work, { recursive: true, force: true }); } });
  },
  async siteImport(c, { id }) {
    if (!brought || brought.id !== id) throw new Refuse('Choose the backup again.'); const dir = S.site.saves || brought.folder && path.join(os.homedir(), brought.folder); if (!okSaves(dir)) throw new Refuse('Open the website once first, so Rabbit Ears knows where it saves.');
    await one('import', async () => { const kept = await site.quiet(() => keep.swap(brought.data, dir)); S.site.saves = dir; S.site.kept = kept; siteNote = { at: Date.now(), text: 'The backup is in place.' + (kept ? ` What was there before is kept as ${path.basename(kept)}.` : '') }; }); drop();
  },
  siteImportNo() { if (!keeping) drop(); },
  async siteBack() {
    const { saves, kept } = S.site; if (!kept || !fs.existsSync(kept)) { S.site.kept = ''; throw new Refuse('There is nothing to go back to.'); }
    await one('import', async () => { S.site.kept = await site.quiet(() => keep.swap(kept, saves)); siteNote = { at: Date.now(), text: 'What was there before the import is back.' + (S.site.kept ? ` The imported one is kept as ${path.basename(S.site.kept)}.` : '') }; });
  },
  async sitePort(c, { value }) { const p = +value; if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Refuse('Use a number from 1024 to 65535, like 8090.'); if (S.site.on) await openSite(p); else S.site.port = p; },
  siteFolder(c, { path: f }) { return siteFolder(String(f || '').trim().replace(/\/index\.html?$/i, '')); },
  async sitePick() { const [f] = await askFolder('Choose the folder with your index.html'); if (f) await siteFolder(f); },
  tvOn(c, { value }) { if (value && !S.tv.lock.hash) throw new Refuse('Pick a 4-digit PIN first.'); S.tv.lock.on = !!value; },
  async tvPin(c, { pin }) { pin = String(pin || '').trim(); if (!okPin(pin)) throw new Refuse('The PIN needs to be 4 digits.'); await setPin(S.tv.lock, pin); S.tv.lock.on = true; },
  tvEach(c, { value }) { if (S.tv.each !== !!value) newPass(S.tv.lock); S.tv.each = !!value; }, tvAgain() { newPass(S.tv.lock); },
  // what a web browser can do. At home and from outside each have their own
  web(c, { home, value }) { const v = pick(value, ['watch', 'ask', 'off']); if (home) { S.webHome = v; if (v === 'ask') S.askHome = true; } else { S.public.web = v; if (v === 'ask') S.public.ask = true; } }, homeAuth(c, { value }) { if (value && !accounts.list.some((a) => !accounts.why(a))) throw new Refuse('Add an account for yourself first, or nobody could watch.'); S.homeAuth = !!value; },
  findable(c, { value }) { S.findable = !!value; announce(); }, startOnAir(c, { value }) { S.startOnAir = !!value; }, autoCheck(c, { value }) { S.autoCheck = !!value; },
  async updateCheck() { await updater.check(); if (updater.found && own().every((x) => x.mixer.status === 'off')) updater.install(); },
  updateInstall() { if (!updater.found) throw new Refuse('Check for updates first.'); updater.install(); },
  updateFrom(c, { repo, token }) {
    repo = String(repo ?? S.updateRepo).trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/*$/, '');
    if (!validRepo(repo)) throw new Refuse('Use the form name/project, like chess-1/rabbit-ears.');
    if (repo !== S.updateRepo) { S.updateToken = ''; updater.found = null; }      // never send one project's token to another
    S.updateRepo = repo; if (typeof token === 'string' && token.trim()) S.updateToken = token.trim().slice(0, 300); updater.message = '';
  },
  updateForgetToken() { S.updateToken = ''; }
};
// what can be pressed while the Preview tab is open: its own settings and the server's
const TEXT = ['between', 'messageOn', 'speed', 'messageAdd', 'messageUse', 'messageRemove', 'tickerOn', 'tickerSpeed', 'sport', 'sportMove', 'lacrosse'];                            // the preview channel has its own message and ticker
const FROM_PREVIEW = new Set([...TEXT, 'preview', 'music', 'startAll', 'stopAll', 'reset', 'hide', 'consoleWindow', 'screensOff', 'lockSettings', 'night', 'addChannel', 'addCamera', 'testCamera', 'removeCamera', 'serverName', 'brandOff', 'brandAlways', 'adsFolder', 'adsPick', 'adsOff', 'publicOn', 'publicSet', 'outPreview', 'acctAdd', 'acctEdit', 'acctWord', 'acctTime', 'acctMost', 'acctOff', 'acctSignOut', 'acctRemove', 'acctPick', 'acctApprove', 'acctDecline', 'acctOutAll', 'acctAsk', 'acctNotice', 'picture', 'address', 'siteOn', 'siteStorage', 'siteExport', 'siteImport', 'siteImportNo', 'siteBack', 'sitePort', 'siteFolder', 'sitePick', 'web', 'homeAuth', 'tvOn', 'tvPin', 'tvEach', 'tvAgain', 'findable', 'startOnAir', 'autoCheck', 'updateCheck', 'updateInstall', 'updateFrom', 'updateForgetToken']);
 // How hard the Mac is working, in the log now and then
function load() {
  const on = channels.filter((c) => c.mixer.status !== 'off'), up = channels.filter((c) => !c.asleep).length, late = channels.reduce((a, c) => a + c.mixer.late, 0), cpu = process.cpuUsage(load.was), secs = (Date.now() - load.at) / 1000, own_ = (cpu.user + cpu.system) / 1e4 / secs; load.was = process.cpuUsage(); load.at = Date.now();
  execFile('ps', ['-axo', 'ppid=,pcpu=,rss='], (e, o) => { let c = 0, m = process.memoryUsage().rss / 1048576, n = 0; for (const l of String(o || '').split('\n')) { const [p, x, r] = l.trim().split(/\s+/).map(Number); if (p === process.pid) { c += x; m += r / 1024; n++; } }
    console.log(`${new Date().toLocaleString('en-US')}  load: ${on.length} on air, ${up} working, server ${own_.toFixed(0)}%, ${n} video programs ${c.toFixed(0)}% (100% is one core of ${os.cpus().length}), memory ${(m / 1024).toFixed(1)} GB, skipped pictures ${late}`); });
}
const health = new Health({ file: path.join(dataDir, 'health.json'), late: () => [...channels, outer].reduce((a, c) => a + (c && c.mixer ? c.mixer.late : 0), 0) });
const counts = new Counts({ file: path.join(dataDir, 'watching.json'), secret: S.secret });
load.at = Date.now(); load.was = process.cpuUsage(); setTimeout(load, 120000).unref(); setInterval(load, 900000).unref();
// The pictures in the control room, sent as they are made: which one, its size, then the picture. One is left out when the page is behind.
const MONITORS = ['program', 'videos', 'camera'];
function live(req, res, id, of) {
  const find = () => id === 'preview' ? extra() : byId(id), was = new Map(); let n = 0, awake = 0, at = performance.now(), timer, beat = 0; req.socket.setNoDelay(true);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }); res.flushHeaders();
  const put = (k, w, h, b) => { const o = Buffer.allocUnsafe(16); [k, w, h, b ? b.length : 0].forEach((x, i) => o.writeUInt32LE(x, i * 4)); res.write(o); if (b) res.write(b); };
  const go = () => {
    timer = setTimeout(go, Math.max(1, (at += 1000 / 30) - performance.now())); if (performance.now() - at > 500) at = performance.now(); const c = find(); n++; if (!c) return res.end();
    if (Date.now() - awake > 1000) { awake = Date.now(); c.touch(); } if (Date.now() - beat > 1000) { beat = Date.now(); put(9, 0, 0); } if (res.writableLength > 1.5e6) return;
    for (const o of of) {
      if (o !== 'program' && n % 2) continue; const k = MONITORS.indexOf(o), x = c.look(o);
      if (!x) { if (c.spatial && o !== 'camera' && c.mixer.status === 'live') { if (was.get(o) !== 'still') { was.set(o, 'still'); c.raw().then((b) => { if (b && was.get(o) === 'still' && !res.destroyed) put(k, 320, 180, b); }).catch(() => {}); } continue; } if (c.spatial && o !== 'camera' && c.mixer.off) { if (was.get(o) !== c.mixer.off) { was.set(o, c.mixer.off); put(k, 640, 360, shrink(c.mixer.off, c.W, c.H, 640, 360)); } continue; } if (was.get(o) !== '') { was.set(o, ''); put(k, 0, 0); } continue; }
      if (was.get(o) === x.id) continue; was.set(o, x.id); const [w, h] = o === 'program' ? [640, 360] : [320, 180]; put(k, w, h, x.w === w ? x.f : shrink(x.f, x.w, x.h, w, h));
    }
  };
  res.on('close', () => clearTimeout(timer)); res.on('error', () => {}); go();
}
// The console: every channel at once, in a window of its own
const space = new Space(videoDir); space.free; let consoleAt = 0; const wall = new Wall({ channels: () => outer ? [...channels, outer] : channels, hidden: () => S.hide, load: () => health.ticks(), sent: () => outside.sent || 0, facts: () => { const o = overview(true), find = (id) => id === 'outside' ? outer : byId(id); return { name: S.name, brand: S.brand || '', run: RUN, hide: S.hide, on: o.on, of: o.of, inside: o.inside, outside: o.outside, late: lates.reduce((a, b) => a + b, 0), rows: o.rows.filter((r) => find(r.id)).map((r) => ({ ...r, rests: !!(find(r.id) || {}).asleep })) }; } });
const redraw = () => own().forEach((c) => { if (c.playlist && c.playlist.wait) c.playlist.drawCard(); });       // an Up next screen that is showing gets the new logo at once
const okHosts = new Set([`localhost:${CONTROL}`, `127.0.0.1:${CONTROL}`]);
const control = http.createServer(async (req, res) => {
  // Refuse other websites open in your browser from pressing these buttons.
  if (!okHosts.has(req.headers.host)) return send(res, 403, { error: 'Open this on the Mac itself.' });
  if (req.headers['sec-fetch-site'] === 'cross-site' && (req.method !== 'GET' || req.headers['sec-fetch-mode'] !== 'navigate')) return send(res, 403, { error: 'Not allowed' });
  const u = new URL(req.url, 'http://localhost'), p = u.pathname, id = u.searchParams.get('ch'), ch = byId(id) || own()[0];
  try {
    if (req.method === 'GET') {
      if (p === '/') return outside.page(res, 'control.html');
      if (p === '/console') return outside.page(res, 'console.html'); if (p === '/api/wall') return wall.add(req, res);
      if (Object.hasOwn(ART, p)) return art(res, p);
      if (p === '/brand.png') return brandArt(res, req);
      if (p.startsWith('/font/')) return font(res, p.slice(6));
      if (p === '/api/state') return send(res, 200, state(id));
      if (p === '/api/health') return send(res, 200, health.state(u.searchParams.get('hours') === '24' ? 24 : 1));
      if (p === '/request-page') return outside.askPage(res, true, u.searchParams.get('of') === 'home'); if (p === '/app-qr.svg' && S.public.app) return send(res, 200, askpage.qr(S.public.app), 'image/svg+xml');
      if (p === '/api/metrics') { const d = +u.searchParams.get('days'); return send(res, 200, { ...counts.state([7, 30, 90, 180, 365].includes(d) ? d : 30, new Map([['preview', 'Channel Previews'], ...own().map((c) => [c.id, plainName(c)])])), accounts: S.homeAuth === true }); }
      if (p === '/hls.js') return file(res, require.resolve('hls.js/dist/hls.light.min.js'), 'text/javascript', 'max-age=86400');
      { const m = /^\/ch\/([a-z0-9]+)\/(live\.m3u8|s\d+\.ts)$/.exec(p), c = m && byId(m[1]); if (c) return m[2] === 'live.m3u8' ? stream(c, res) : file(res, path.join(c.dir, m[2]), 'video/mp2t', 'no-store'); }   // the live view on Home. Not counted as someone watching
      if (p === '/api/files') return send(res, 200, { ...files.count(id === 'all' ? files.everything(videoDir, cfg) : files.videosIn(ch.videoDir)), name: ch.cfg.name, folders: ch.cfg.pictures.folders.length, trash: mac });
      if (p === '/api/radio') { const kind = u.searchParams.get('kind'), name = str(u.searchParams.get('name'), 60).trim(); if (!Object.hasOwn(KINDS, kind) && name.length < 2) return send(res, 400, { error: 'Type a station name.' }); try { return send(res, 200, { list: await stations(Object.hasOwn(KINDS, kind) ? { kind } : { name }) }); } catch { return send(res, 502, { error: 'The list of stations can\'t be reached right now.' }); } }
      if (p === '/api/live') return live(req, res, id, String(u.searchParams.get('of') || 'program').split(',').filter((x) => MONITORS.includes(x)));
      if (p === '/api/preview' && id === 'outside') { if (outer) outer.touch(); const b = outer && outer.mixer.preview('program'); return b ? send(res, 200, b, 'application/octet-stream') : send(res, 204, '', 'text/plain'); }
      if (p === '/api/preview') { if (id !== 'preview' || extra()) ch.touch(); if (ch.spatial && id !== 'preview') { const b = u.searchParams.get('of') === 'camera' ? null : await ch.raw(); return b ? send(res, 200, b, 'application/octet-stream') : send(res, 204, '', 'text/plain'); } const b = id === 'preview' && !extra() ? null : ch.mixer.preview(u.searchParams.get('of')); return b ? send(res, 200, b, 'application/octet-stream') : send(res, 204, '', 'text/plain'); }
      return send(res, 404, { error: 'Not found' });
    }
    if (req.method !== 'POST' || req.headers['x-rabbit-ears'] !== '1') return send(res, 403, { error: 'Not allowed' });
    if (p === '/api/action') {
      const b = JSON.parse(await readBody(req, 20000)); if (!Object.hasOwn(actions, b.type)) throw new Refuse('Unknown button.');
      const home = ['home', 'accounts', 'server'].includes(b.ch), pre = b.ch === 'preview' || home; if (pre && !FROM_PREVIEW.has(b.type)) throw new Refuse('Pick a channel first.'); if (b.ch && !pre && !byId(b.ch)) throw new Refuse('That channel was removed.');
      const c = pre && TEXT.includes(b.type) ? extra() || { cfg: cfg.preview, drawMessages() {}, drawScores() {} } : !pre && byId(b.ch) || own()[0]; if (!home && (pre ? extra() : byId(b.ch))) (pre ? extra() : c).touch(); const go = await actions[b.type](c, b); if (pre && outer && TEXT.includes(b.type)) { outer.drawMessages(); outer.drawScores(); } save(); return send(res, 200, state(['addChannel', 'removeChannel'].includes(b.type) ? go : home ? b.ch : pre ? 'preview' : c.id));
    }
    if (p === '/api/site-import') {
      if (!S.site.storage || !hasHelper(S.site.folder)) { req.resume(); throw new Refuse('Turn on Local site storage first.'); } const f = path.join(dataDir, `import-${Date.now()}.part`);
      return void await one('check', async () => { try { await pipelineP(req, fs.createWriteStream(f, { mode: 0o600 })); drop(); brought = { id: Date.now().toString(36), ...await keep.check(f, dataDir) }; const { id: i, made, files: n, bytes } = brought; send(res, 200, { ...state('server'), brought: { id: i, made, files: n, size: size(bytes) } }); } finally { fs.rmSync(f, { force: true }); } });
    }
    if (p === '/api/brand') {
      const b = await readBody(req, 15e6); let out; try { out = tidy(b); } catch { throw new Refuse('That logo could not be opened. Use a PNG, JPG, WebP or SVG.'); }
      const t = brandFile + '.new'; fs.writeFileSync(t, out); fs.renameSync(t, brandFile); S.brand = Date.now().toString(36); setBrand(S.brand, out); redraw(); save(); return send(res, 200, state(id));
    }
    if (p === '/api/image') {
      const b = await readBody(req, 30e6), t = ch.image + '.new'; fs.writeFileSync(t, b);
      if (!isPicture(b)) { fs.unlinkSync(t); throw new Refuse('That image could not be opened. Use a JPG, PNG or WebP.'); }
      fs.renameSync(t, ch.image); ch.cfg.offLook = 'image'; await ch.drawOff(); save(); return send(res, 200, state(ch.id));
    }
    if (p === '/api/video') {
      const name = str(u.searchParams.get('name'), 200).split(/[\\/]/).pop().replace(/:/g, '-').replace(/^\.+/, ''), dir = ch.videoDir;
      if (!name || !TYPES.has(path.extname(name).toLowerCase())) throw new Refuse('That is not a video file this can play.');
      let to = path.join(dir, name);
      if (ch.cfg.hidden.includes(name) && fs.existsSync(to)) { req.resume(); ch.playlist.unhide(name); await ch.playlist.scan(); return send(res, 200, state(ch.id)); }
      const q = path.parse(name); for (let i = 2; fs.existsSync(to); i++) to = path.join(dir, `${q.name} ${i}${q.ext}`);
      const part = path.join(dir, `.${path.basename(to)}.${process.pid}.${Date.now()}.part`);
      return pipeline(req, fs.createWriteStream(part), (e) => { if (e) { fs.rm(part, { force: true }, () => {}); if (!res.destroyed) send(res, 500, { error: 'The copy did not finish. Check free space and try again.' }); return; } try { fs.renameSync(part, to); } catch { return send(res, 400, { error: 'That channel was removed.' }); } send(res, 200, state(ch.id)); });
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof No) return send(res, 400, { error: e.message }); if (!(e instanceof Refuse) && !(e instanceof SyntaxError)) console.error(e);
    if (!res.headersSent) send(res, e instanceof Refuse ? 400 : 500, { ask: e.ask, error: e instanceof Refuse ? e.message : 'Something went wrong. Check the Terminal window.' });
  }
});
control.requestTimeout = 0;

// ---- announce the server on the network so the iPhone and Apple TV apps can find it
let bonjour;
function announce() { if (!mac) return; if (bonjour) bonjour.kill(); bonjour = null; if (!S.findable) return; bonjour = spawn('dns-sd', ['-R', S.name, '_rabbitears._tcp', '.', String(port)], { stdio: 'ignore' }); bonjour.on('error', () => {}); }
const fail = (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${e.port} is already in use. Is Rabbit Ears already running?` : e.message); quit(1); };
control.on('error', fail);
let closing = false;
function quit(code = 0) { if (closing) return; closing = true; if (!code) wall.bye(); health.save(); counts.save(); outside.stop(); if (accounts.dirty) accounts.save(); if (outer) outer.close(); channels.forEach((c) => c.close()); if (bonjour) bonjour.kill(); site.close(); drop(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(code); }
process.on('SIGINT', () => quit()); process.on('SIGTERM', () => quit()); process.on('SIGHUP', () => quit());
// Something nobody thought of went wrong: write it down, and start again with every channel where it was. Not without end, and not for a new version that never worked: start.sh puts the old one back then
const crashFile = path.join(dataDir, 'crashes.json'), crashes = () => { try { return JSON.parse(fs.readFileSync(crashFile, 'utf8')).filter(Number.isFinite); } catch { return []; } };
const crashed = (e) => {
  if (closing) return; console.error(new Date().toLocaleString('en-US') + '  Something went wrong:', e); const now = Date.now(), list = [...crashes(), now].slice(-20), often = list.filter((t) => now - t < 600000).length > 5;
  const code = often || fs.existsSync(path.join(__dirname, '.update-pending')) ? 1 : 75; setTimeout(() => process.exit(code), 4000); try { fs.writeFileSync(crashFile, JSON.stringify(list)); } catch {}
  try { cfg.resume = Object.fromEntries(channels.map((c) => [c.id, c.resume()])); save(); } catch {} try { quit(code); } catch { process.exit(code); }
};
process.on('uncaughtException', crashed); process.on('unhandledRejection', crashed);
if (process.env.BREAK) setTimeout(() => { if (!crashes().length) throw new Error('A test of what happens'); }, +process.env.BREAK);
if (process.env.RABBIT_EARS_APP) process.stdin.on('end', () => quit()).on('error', () => quit()).resume();   // the Mac app has gone
openPort(S.address ? readAddress(S.address).p : WATCH).then(() => control.listen(CONTROL, '127.0.0.1', () => {
  announce(); runOuter(); if (S.public.on) outside.start(); if (S.site.on) openSite(S.site.port).catch((e) => { siteError = e.message; });
  if (mac) spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {});
  console.log(`\n  Rabbit Ears ${updater.state().version} is running.\n\n  Control room:  http://localhost:${CONTROL}\n  Watch:         ${address()}\n  Videos folder: ${videoDir}\n\n  Press Control-C to quit.\n`);
  if (mac && !process.env.NO_OPEN) spawn('open', [`http://localhost:${CONTROL}`], { stdio: 'ignore' }).on('error', () => {});
})).catch(fail);
