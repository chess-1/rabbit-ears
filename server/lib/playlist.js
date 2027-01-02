'use strict';
// The running order: every video in the folder, in your order, looping back to the top.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process'), { Decoder, probe, FFMPEG } = require('./decoder');
const TYPES = new Set(['.mp4', '.m4v', '.mov', '.mkv', '.avi', '.wmv', '.asf', '.webm', '.flv', '.mpg', '.mpeg', '.vob', '.ts', '.mts', '.m2ts', '.3gp', '.ogv', '.divx', '.mxf', '.aivu']);

// When a video that is ready at this moment may start: the next quarter hour, say. Up to a minute late still counts, since the clock reads the same.
// (unless the last video began in that same minute: then it is the next one's turn to wait).
function slot(ms, minutes, began = -Infinity) {
  if (!minutes) return ms; const step = minutes * 60000, off = new Date(ms).getTimezoneOffset() * 60000, local = ms - off, at = Math.floor(local / step) * step;
  return local - at < 60000 && began < at + off ? ms : at + step + off;
}
// One picture from about a quarter of the way in, filling the screen. ffmpeg picks a typical one, so not a black or blurred moment.
function still(file, seconds, w, h) {
  return new Promise((ok) => {
    const at = seconds * (0.22 + Math.random() * 0.06), out = [], p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', at.toFixed(2), '-i', file, '-map', '0:v:0', '-vf', `thumbnail=40,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},format=rgba`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 });
    p.stdout.on('data', (b) => out.push(b)); p.on('error', () => ok(null)); p.on('close', () => { const b = Buffer.concat(out); ok(b.length === w * h * 4 ? b : null); });
  });
}

const LEAD = +process.env.ADS_LEAD || 10000;   // the Up next screen shows at least this long before and after the commercials
const BACK = 210;   // pictures made at once when a channel starts again: seven seconds, so a viewer on a weak connection has something in hand
class Playlist {
  constructor({ dir, cfg, save, w, h, fps, graphics }) {
    Object.assign(this, { dir, cfg, save, w, h, fps, graphics, wait: null, card: null, items: [], cur: null, dec: null, pre: null, played: 0, sizes: new Map(), last: null });
    this.scan(); this.timer = setInterval(() => this.scan(), 2000);
  }
  // ---- commercials: only while the Up next screen is up. It shows first, then they play for up to the minutes you picked, then it is back. In a long wait the same again after a while, if you want. They never move a start time.
  adTime(now = Date.now()) { const a = this.cfg.ads, w = this.wait; if (!w || !a || !a.on || !this.ads || !this.ads.good.length) return null; const long = a.minutes * 60000, n = a.every ? Math.max(0, Math.floor((now - w.from - LEAD) / (long + a.every * 60000))) : 0, at = w.from + LEAD + n * (long + a.every * 60000);
    if (w.turn !== n) { w.turn = n; w.full = false; w.ads = 0; } const from = Math.max(at, w.woke || 0), to = Math.min(at + long, w.until - LEAD); return to - from >= 5000 ? { from, to } : null; }
  adOpen(i, to) { return { ...i, to, dec: new Decoder({ input: ['-i', i.file], w: this.w, h: this.h, fps: this.fps, audio: i.audio, big: i.big }), n: 0 }; }
  adStop() { for (const k of ['ad', 'adNext']) { const a = this[k]; this[k] = null; if (a) a.dec.stop(); } }
  adPlay(now = Date.now()) {
    const t = this.adTime(now); if (!t || now < t.from || now >= t.to) { if (this.ad) { this.adStop(); this.scene++; } return null; }
    let a = this.ad; if (a && (a.dec.done || a.dec.stuck)) { if (!a.n) { const i = this.ads.items.get(a.file); if (i) i.bad = true; } a.dec.stop(); a = this.ad = this.adNext; this.adNext = null; this.scene++; }
    if (!a) { if (this.wait.full || !this.card || !this.card.frame) return null; const i = this.ads.pick((t.to - now) / 1000, !this.wait.ads); if (!i) { this.wait.full = true; return null; } this.wait.ads = (this.wait.ads || 0) + 1; a = this.ad = this.adOpen(i, t.to); this.scene++; }
    const left = this.adLeft, room = (t.to - now) / 1000 - left; if (left < 2 && !this.adNext && !this.wait.full) { const i = room >= 5 && this.ads.pick(room - 0.5); if (i) this.adNext = this.adOpen(i, t.to); else this.wait.full = true; }
    const n = 48000 / this.fps * 4; if (!a.dec.ready(n)) return { frame: this.last, sound: null }; const f = a.dec.frame(); a.n++; this.last = f; return { frame: f, sound: a.audio ? a.dec.sound(n) : null };
  }
  get adLeft() { const a = this.ad; return a ? Math.min(a.seconds - a.n / this.fps, (a.to - Date.now()) / 1000) : 99; }
  title(name) { return this.cfg.titles[name] || path.parse(name).name; }
  about(name) { return this.cfg.about[name] || ''; }
  async scan() {
    if (this.scanning) return; this.scanning = true;
    try {
      const names = fs.readdirSync(this.dir).filter((n) => !n.startsWith('.') && TYPES.has(path.extname(n).toLowerCase()));
      const have = new Set(names);
      if (this.items.some((i) => !have.has(i.name))) this.items = this.items.filter((i) => have.has(i.name));
      const todo = names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); while (todo.length) {
        const name = todo.splice(Math.max(0, todo.indexOf(this.want)), 1)[0];      // the one a channel is waiting for comes first
        if (this.cfg.hidden.includes(name) || this.items.some((i) => i.name === name)) continue;
        const { size, mtimeMs } = fs.statSync(path.join(this.dir, name)), key = size + ':' + mtimeMs;
        // wait until a file has stopped growing before using it
        if (this.sizes.get(name) !== key && Date.now() - mtimeMs < 4000) { this.sizes.set(name, key); continue; }
        const p = await probe(path.join(this.dir, name));
        this.items.push({ name, seconds: p.seconds, audio: p.audio, big: p.big, rate: p.seconds ? size * 8 / p.seconds / 1e6 : 0, bad: !p.ok && !(p.seconds && path.extname(name).toLowerCase() === '.aivu') });   // Apple Immersive video: only the headset has to understand it
      }
      const rank = (n) => { const i = this.cfg.order.indexOf(n); return i < 0 ? 1e9 : i; };
      this.items.sort((a, b) => rank(a.name) - rank(b.name));
      const order = this.items.map((i) => i.name);
      if (order.length && order.join('\n') !== this.cfg.order.join('\n')) { this.cfg.order = order; this.save(); }
      this.read = true;                                                                    // the whole folder has been looked at once
    } catch (e) { console.error('Could not read the video folder: ' + e.message); }
    this.scanning = false;
  }
  get playable() { return this.items.filter((i) => !i.bad); }
  get random() { return !!(this.cfg.shuffle && this.cfg.shuffle.on); }
  // ---- random order. Each round is every video once, in an order worked out from a number, so the guide knows it as far ahead as it likes.
  // What has played this round is written down: a video added later still gets its turn, and one you play yourself doesn't come twice.
  get mix() { return this.mixed ||= { round: this.cfg.shuffle.round, done: new Set(this.cfg.shuffle.done), last: this.cfg.shuffle.done.at(-1) }; }
  shuffle(on) { const o = this.cfg.shuffle; o.on = !!on; if (on) { o.seed = crypto.randomBytes(8).toString('hex'); o.round = 0; o.done = this.cur && !this.wait ? [this.cur] : []; } this.mixed = this.rounds = null; }
  round(r) {
    const p = this.playable, key = p.map((i) => i.name).join('\n'); if (!this.rounds || this.roundsOf !== key || this.rounds.size > 5000) { this.rounds = new Map(); this.roundsOf = key; }
    if (!this.rounds.has(r)) this.rounds.set(r, p.map((i) => [crypto.createHash('md5').update(`${this.cfg.shuffle.seed} ${r} ${i.name}`).digest('hex'), i.name]).sort((a, b) => a[0] < b[0] ? -1 : 1).map((x) => x[1])); return this.rounds.get(r);
  }
  mark(m, name) { if (m.last === name) return; if (!this.round(m.round).some((n) => !m.done.has(n))) { m.round++; m.done.clear(); } m.done.delete(name); m.done.add(name); m.last = name; }
  then(m, name) { const n = this.round(m.round).find((x) => !m.done.has(x) && x !== name); if (n) return n; const o = this.round(m.round + 1); return o[0] === name && o.length > 1 ? o[1] : o[0]; }   // never the same one twice in a row
  // From this video on, without end
  *line(first) {
    const p = this.playable; if (!this.random) { for (let i = Math.max(0, p.indexOf(first)); ; i++) yield p[i % p.length]; }
    const by = new Map(p.map((i) => [i.name, i])), m = { ...this.mix, done: new Set(this.mix.done) }; for (let n = by.has(first.name) ? first.name : this.then(m, first.name); ; n = this.then(m, n)) { this.mark(m, n); yield by.get(n); }
  }
  after(name) { const p = this.playable; if (!p.length) return null; if (this.random) { const n = this.then(this.mix, name); return p.find((i) => i.name === n); } return p[(p.findIndex((i) => i.name === name) + 1) % p.length]; }
  openItem(item, at = 0, plain) { return { name: item.name, item, at, dec: this.asleep ? null : new Decoder({ input: [...(at ? ['-ss', String(at)] : []), '-i', path.join(this.dir, item.name)], w: this.w, h: this.h, fps: this.fps, audio: item.audio, big: item.big && !plain }) }; }
  play(name, at = 0) {
    this.reset();
    const item = this.playable.find((i) => i.name === name) || (this.random ? this.after(this.mix.last) : this.playable[0]);
    if (item) this.use(this.openItem(item, item.name === name && at < item.seconds - 5 ? at : 0));
  }
  use(o) { this.adStop(); if (this.random) { const m = this.mix, s = this.cfg.shuffle; if (m.last !== o.name) { this.mark(m, o.name); s.round = m.round; s.done = [...m.done]; this.save(); } } this.cur = o.name; this.item = o.item; this.dec = o.dec; this.played = Math.round((o.at || 0) * this.fps); this.began = false; this.wait = null; this.card = null; this.scene = (this.scene || 0) + 1; }
  get left() { return this.wait ? this.adLeft : this.item ? this.item.seconds - this.played / this.fps : 99; }   // seconds, for fading the sound out
  reset() { this.adStop(); if (this.dec) this.dec.stop(); if (this.pre) this.pre.dec.stop(); this.dec = this.pre = this.wait = this.card = null; this.cur = null; this.played = 0; this.last = null; }
  get minutes() { return this.cfg.space.on ? this.cfg.space.minutes : 0; }
  // The video after this one, even if this one was removed while its "Up next" screen is showing.
  nextUp() { const p = this.playable; return this.wait && !p.some((i) => i.name === this.cur) ? p.find((i) => i.name === this.wait.name) || p[0] : this.after(this.cur); }
  // Between videos: a screen saying what is next, until the clock reaches its start time.
  hold(name, until) { this.adStop(); if (this.dec) this.dec.stop(); if (this.pre) this.pre.dec.stop(); this.dec = this.pre = null; this.scene = (this.scene || 0) + 1; this.wait = { name, until, from: Date.now() }; this.drawCard(); }
  // After a restart in the middle of an "Up next" screen.
  playAfter(name) { this.reset(); const nx = this.after(name), at = slot(Date.now(), this.minutes); if (!nx) return; if (at <= Date.now()) return this.play(nx.name); this.cur = name; this.hold(nx.name, at); }
  respace() { if (this.wait) { this.wait.until = slot(Date.now(), this.minutes); this.drawCard(); } }
  // Got ready a little early, so it is there the moment the video ends.
  drawCard(name = this.wait.name, until = this.wait.until, anyway) {
    if (this.asleep && !anyway) return;
    const key = [name, until, this.title(name), this.cfg.name, this.graphics.floor(this.cfg), this.graphics.brand, Math.ceil((until - Date.now()) / 60000)].join('\n'), item = this.items.find((i) => i.name === name), was = this.card; if (!item || was && was.key === key) return;
    const draw = (c) => { c.frame = this.graphics.upNext({ base: c.base, title: this.title(name), channel: this.cfg.name, at: until, cfg: this.cfg }); };
    if (was && was.name === name && was.base) { was.key = key; try { draw(was); } catch (e) { console.error('The up next screen could not be drawn: ' + e.message); } return; }      // the same picture, a minute later
    if (was && was.name === name && !was.failed) return;                                                                                                     // its picture is on the way
    const c = this.card = { key, name, frame: null };
    still(path.join(this.dir, name), item.seconds, this.w, this.h).then((pic) => { if (this.card !== c) return; c.base = this.graphics.upNextBase(pic); c.key = ''; if (this.wait) this.drawCard(undefined, undefined, anyway); else draw(c); }).catch((e) => { c.failed = true; console.error('The up next screen could not be drawn: ' + e.message); });
  }
  // Nobody is watching: no pictures are made, but the clock runs on, so the guide stays true and a viewer joins at the right moment.
  get canRest() { return this.playable.every((i) => i.seconds > 0); }
  get hungry() { return !this.wait && !!this.dec && !this.dec.done && this.dec.frames.length < 2; }
  rest() { this.asleep = true; this.adStop(); if (this.dec) this.dec.stop(); if (this.pre) this.pre.dec.stop(); this.dec = this.pre = this.card = this.last = null; }
  coast(n, now = Date.now()) {
    if (!this.cur) { if (this.playable.length) this.play(); return; }
    for (let i = 0; i < 2000; i++) {
      if (this.wait) { const nx = this.nextUp(), go = this.wait.until; if (!nx) return this.reset(); this.wait.name = nx.name; if (now < go) return; this.use(this.openItem(nx, (now - go) / 1000)); this.began = true; n = 0; }
      this.played += n; n = 0; const over = this.played / this.fps - this.item.seconds; if (over <= 0) return;
      const end = now - over * 1000, nx = this.after(this.cur); if (!nx) return this.reset(); const go = slot(end, this.minutes, end - this.item.seconds * 1000);
      if (go > now) { this.hold(nx.name, go); this.wait.from = end; return; } this.use(this.openItem(nx, (now - go) / 1000)); this.began = true;
    }
  }
  // Someone is watching again. Starts a moment back, so there is something to send right away. Says how many pictures back.
  unrest() { this.asleep = false; if (this.wait) { this.wait.woke = Date.now() + 5000; this.wait.full = false; this.wait.ads = 0; } if (!this.cur || this.wait) return BACK; const back = Math.min(BACK, this.played); this.played -= back; this.dec = this.openItem(this.item, this.played / this.fps).dec; this.began = true; return back; }
  waiting() {
    const w = this.wait, nx = this.nextUp(), now = Date.now(); if (!nx) { this.reset(); return true; }
    if (nx.name !== w.name) { w.name = nx.name; if (this.pre) this.pre.dec.stop(); this.pre = null; }
    this.drawCard();
    if (w.until - now < 3000 && !this.pre) this.pre = this.openItem(nx);
    if (now < w.until) { const a = this.adPlay(now); if (a) return a; if (this.card && this.card.frame) this.last = this.card.frame; return true; }
    const o = this.pre || this.openItem(nx); this.pre = null; this.use(o); return false;
  }
  next() {
    if (this.wait) { const a = this.waiting(); if (a) return a === true ? { frame: this.last, sound: null } : a; }
    if (!this.dec) { if (!this.playable.length) return { frame: null, sound: null }; this.play(); }
    const left = this.item.seconds - this.played / this.fps, nx = this.after(this.cur);
    // open the next video early so there is no gap
    const over = Date.now() + left * 1000, began = Date.now() - this.played / this.fps * 1000, at = slot(over, this.minutes, began);
    if (nx && left < 25 && this.minutes && at > over) this.drawCard(nx.name, at);
    if (nx && left < 3 && at <= over && !this.pre) this.pre = this.openItem(nx);
    if (this.pre && (!nx || this.pre.name !== nx.name)) { this.pre.dec.stop(); this.pre = null; }
    // It stopped giving pictures: open it again at the same place, without the video chip. If that hangs too, go on to the next video
    if (this.dec.stuck) { const h = this.hung, again = !!h && h.scene === this.scene && this.played - h.played < 10 * this.fps; console.error(again ? 'A video hung twice, going on to the next one.' : 'A video hung, opening it again.'); this.dec.stop(); if (!again) { this.hung = { scene: this.scene, played: this.played }; this.dec = this.openItem(this.item, this.played / this.fps, true).dec; } else this.began = true; }
    if (this.dec.done) {
      if (!this.began) this.item.bad = true;   // could not be played at all: skip it from now on
      this.dec.stop();
      const go = slot(Date.now(), this.minutes, began); if (nx && this.began && go > Date.now()) { this.hold(nx.name, go); return { frame: this.last, sound: null }; }
      const o = this.pre || (this.after(this.cur) && this.openItem(this.after(this.cur)));
      this.pre = null;
      if (!o) { this.reset(); return { frame: null, sound: null }; }
      this.use(o);
    }
    const n = 48000 / this.fps * 4;
    if (!this.dec.ready(n)) return { frame: this.last, sound: null };
    const f = this.dec.frame(); this.played++; this.began = true; this.last = f;
    return { frame: f, sound: this.item.audio ? this.dec.sound(n) : null };
  }
  // Now and later, with real times. The guide and the control room both read this.
  schedule(now = Date.now(), end = now + 5 * 3600e3, most = 300) {
    const list = this.playable, out = []; if (!this.cur || !list.length) return out; let t, v;
    if (this.wait) { const nx = this.nextUp(); t = Math.max(now, this.wait.until); out.push({ kind: 'next', name: nx.name, start: this.wait.from, end: t }); v = nx; }
    else { v = list.find((x) => x.name === this.cur) || this.item || list[0]; t = now - this.played / this.fps * 1000; }
    const line = this.line(v); v = line.next().value;
    while (t < end && out.length < most) { const nx = line.next().value, stop = t + Math.max(1, v.seconds) * 1000, to = slot(stop, this.minutes, t); out.push({ kind: 'video', name: v.name, start: Math.round(t), end: Math.round(stop) });
      if (to > stop) out.push({ kind: 'next', name: nx.name, start: Math.round(stop), end: Math.round(to) });   // the wait for the next start time
      t = to; v = nx; }
    return out;
  }
  move(name, d) {
    const i = this.items.findIndex((x) => x.name === name), j = i + d;
    if (i < 0 || j < 0 || j >= this.items.length) return;
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    this.cfg.order = this.items.map((x) => x.name); this.save();
  }
  remove(name) {
    if (!this.items.some((i) => i.name === name)) return;
    const wasOn = this.cur === name, nx = this.after(name);
    this.items = this.items.filter((i) => i.name !== name);
    this.cfg.hidden.push(name); this.cfg.order = this.items.map((x) => x.name); this.save();
    if (wasOn && !this.wait) { this.reset(); if (nx && nx.name !== name) this.play(nx.name); }
  }
  unhide(name) { this.cfg.hidden = this.cfg.hidden.filter((n) => n !== name); this.items = this.items.filter((i) => i.name !== name); this.save(); }
}
Playlist.prototype.close = function () { clearInterval(this.timer); this.reset(); };
module.exports = { BACK, Playlist, TYPES, slot, still };
