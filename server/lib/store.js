'use strict';
// Settings, saved as one JSON file that only your user account can read (it holds camera links).
const fs = require('fs'), path = require('path'), os = require('os');
const mac = process.platform === 'darwin';
// Before version 0.6 the app was called Home Channel. If its folders are already here, keep using them.
const place = (now, before) => { now = path.join(os.homedir(), now); before = path.join(os.homedir(), before); return !fs.existsSync(now) && fs.existsSync(before) ? before : now; };
const dataDir = process.env.RABBIT_EARS_DATA || (mac ? place('Library/Application Support/Rabbit Ears', 'Library/Application Support/Home Channel') : place('.rabbit-ears', '.home-channel'));
const videoDir = process.env.RABBIT_EARS_VIDEOS || (mac ? place('Movies/Rabbit Ears', 'Movies/Home Channel') : place('Videos/Rabbit Ears', 'Videos/Home Channel'));
const file = path.join(dataDir, 'settings.json'), oldFile = path.join(dataDir, 'config.json');

const channel = (over = {}) => ({
  id: 'ch' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36), name: 'Home Channel', folder: '',
  plays: 'videos', order: [], hidden: [], titles: {}, about: {},
  pictures: { folders: [], inside: true, seconds: 10, shuffle: true, title: '' },
  camera: null, cameraSound: true, onDrop: 'videos', fadeSeconds: 2,
  space: { on: true, minutes: 30 }, shuffle: { on: false, seed: '', round: 0, done: [] }, lock: { on: false, salt: '', hash: '', version: '' },
  between: { kind: 'dissolve', seconds: 1 }, ads: { on: false, minutes: 2, every: 5 },
  messageOn: false, messages: [], speed: 'Normal',
  tickerOn: true, tickerSpeed: 4, sports: ['nfl', 'nhl', 'lacrosse', 'mls'].map((id, i) => ({ id, on: i < 2, live: true, next: true, final: true })), lacrosse: { nll: true, pll: true, college: false },
  offLook: 'bars', offText: 'Back soon', public: false, adult: false, ...over
});
const previewOf = (o = {}) => { const d = { on: false, seconds: 60, place: 'glass', next: true, lineup: true, list: 60, music: { on: false, kind: 'hits', station: null, volume: 1 }, title: '', pick: {} }; const c = channel(), k = o.clips; if (k && ![60, 120, 180, 300].includes(k.list)) k.list = 60; return { ...c, ...o, id: 'preview', plays: 'preview', name: o.name || 'Preview', camera: null, tickerOn: !!o.tickerOn, messageOn: !!o.messageOn, offLook: 'bars', offText: 'Clips start soon', between: { ...c.between, ...o.between }, clips: { ...d, ...o.clips, music: { ...d.music, ...(o.clips || {}).music } } }; };
const server = () => ({ name: os.hostname().replace(/\.(local|lan|home)$/i, '').replace(/-/g, ' ') || 'Rabbit Ears', height: 720, address: '', brand: '', brandAlways: false, ads: '', public: { on: false, port: 8443, how: 'ip', name: '', quality: 'normal', ask: true, web: 'watch', app: '', notice: { on: false, text: '', id: '', until: 0 }, pick: {} }, picture: '', site: { on: false, folder: '', port: 8090, storage: false, saves: '', kept: '' }, night: { idle: 0, nightly: false, at: '23:00' }, hide: false, webHome: 'watch', askHome: true, homeAuth: false, findable: true, startOnAir: true, cameras: [], updateRepo: 'chess-1/rabbit-ears', updateToken: '', autoCheck: true, tv: { id: 'tv', each: false, lock: { on: false, salt: '', hash: '', version: '' } } });

// Settings from version 0.3 and earlier had one channel. The old file is left alone so going back still works.
function fromOld(o) {
  const c = channel({ space: { on: false, minutes: 30 } }), s = server(), take = (to, keys) => { for (const k of keys) if (o[k] !== undefined) to[k] = o[k]; };
  take(c, ['name', 'order', 'hidden', 'camera', 'cameraSound', 'onDrop', 'fadeSeconds', 'messageOn', 'speed', 'tickerOn', 'sports', 'lacrosse', 'offLook', 'offText']);
  take(s, ['height', 'cameras', 'startOnAir', 'updateRepo', 'updateToken', 'autoCheck']);
  if (o.message) c.messages = [{ id: 'm1', text: o.message, on: true }];
  const img = path.join(dataDir, 'off-air-image'); if (fs.existsSync(img)) fs.copyFileSync(img, path.join(dataDir, 'off-air-' + c.id));
  return { server: s, channels: [c], resume: o.resume ? { [c.id]: o.resume } : null };
}
function read(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch (e) { const keep = f + '.unreadable-' + Date.now(); fs.copyFileSync(f, keep); console.error('Settings could not be read. Starting fresh; a copy is kept at ' + keep); return null; }
}
fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 }); try { fs.chmodSync(dataDir, 0o700); for (const n of ['settings.json', 'accounts.json']) if (fs.existsSync(path.join(dataDir, n))) fs.chmodSync(path.join(dataDir, n), 0o600); } catch {} fs.mkdirSync(videoDir, { recursive: true });
let cfg = null, was = null;
if (fs.existsSync(file)) { const o = read(file); if (o && Array.isArray(o.channels) && o.channels.length) { was = o.server; const d = channel({ space: { on: false, minutes: 30 } }); cfg = { resume: null, ...o, server: { ...server(), ...o.server, site: { ...server().site, ...(o.server || {}).site }, public: { ...server().public, ...(o.server || {}).public, notice: { ...server().public.notice, ...((o.server || {}).public || {}).notice } }, night: { ...server().night, ...(o.server || {}).night }, tv: { ...server().tv, ...(o.server || {}).tv } }, channels: o.channels.map((c) => ({ ...d, ...c, pictures: { ...d.pictures, ...c.pictures }, space: c.space && c.space.on ? { ...d.space, ...c.space } : d.space, lock: { ...d.lock, ...c.lock }, ads: { ...d.ads, ...c.ads }, shuffle: { ...d.shuffle, done: [], ...c.shuffle } })) }; } }
else if (fs.existsSync(oldFile)) { const o = read(oldFile); if (o) cfg = fromOld(o); }
// Before version 0.38 one switch covered watching in a browser at home and from outside. Now each has its own
const split = (s, was) => { if (was && was.webHome === undefined) { s.webHome = was.appOnly || was.web === false ? 'off' : 'watch'; if (was.appOnly && s.public.web !== 'ask') s.public.web = 'off'; s.askHome = s.public.ask !== false; } delete s.appOnly; delete s.web; };
cfg ||= { server: server(), channels: [channel()], resume: null };
if (['chhess/home-channel', 'chhess/rabbit-ears'].includes(cfg.server.updateRepo)) { cfg.server.updateRepo = 'chess-1/rabbit-ears'; cfg.server.updateToken = ''; }
split(cfg.server, was); cfg.preview = previewOf(cfg.preview);
cfg.server.secret ||= require('crypto').randomBytes(32).toString('hex');
let gone = false; const forget = () => { gone = true; };   // after a reset nothing may write the old settings back
function save() { if (gone) return; const tmp = file + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), { mode: 0o600 }); fs.renameSync(tmp, file); }
module.exports = { cfg, save, forget, dataDir, videoDir, mac, newChannel: channel };
