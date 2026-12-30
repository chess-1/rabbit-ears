'use strict';
// The Preview channel: short pieces from the other channels, chosen as it goes.
// It answers the same calls as the video list, so the mixer doesn't care which one it is playing.
const path = require('path'), { Decoder } = require('./decoder'), { Slides } = require('./slides'), { still } = require('./playlist');
const LIST = 10;                                                       // seconds for the Coming up list
const mix = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clock = (t) => { const d = new Date(t), hm = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() || t - Date.now() < 6 * 3600e3 ? hm : d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + hm; };
// Anywhere in the video that leaves room for the clip, and well away from where the last one began.
function spot(seconds, len, before, random = Math.random) {
  const room = seconds - len; if (room <= 1) return 0; let best = random() * room; if (before === undefined) return best;
  for (let i = 0; i < 4; i++) { const t = random() * room; if (Math.abs(t - before) > Math.abs(best - before)) best = t; } return best;
}

class Clips {
  constructor({ cfg, sources, w, h, fps, graphics }) { Object.assign(this, { cfg, sources, w, h, fps, graphics, bags: new Map(), spots: new Map(), turn: [], since: 0, last: null }); this.reset(); }
  get o() { return this.cfg.clips; }
  get playable() { return [true]; }
  used() { return this.sources().filter((c) => c.mixer.status === 'live' && c.main.playable.length); }
  // One clip from every channel, in a new order each round. A video comes back only when the rest of its channel has had a turn.
  choose() {
    const all = this.used(); if (!all.length) return null; this.turn = this.turn.filter((c) => all.includes(c));
    if (!this.turn.length) {
      if (this.o.lineup && this.since >= Math.max(3, all.length)) { this.since = 0; return { card: true, len: LIST * this.fps }; }
      this.turn = mix(all); if (this.turn.length > 1 && this.turn[0] === this.lastCh) this.turn.push(this.turn.shift());
    }
    const ch = this.lastCh = this.turn.shift(), len = this.o.seconds; this.since++;
    if (ch.cfg.plays === 'pictures') return { ch, title: ch.cfg.pictures.title || 'Pictures', len: len * this.fps };
    const list = ch.playlist.playable; let bag = (this.bags.get(ch.id) || []).filter((n) => list.some((i) => i.name === n));
    if (!bag.length) { bag = mix(list.map((i) => i.name)); if (bag.length > 1 && bag[0] === ch.lastClip) bag.push(bag.shift()); }
    const name = ch.lastClip = bag.shift(), item = list.find((i) => i.name === name), key = ch.id + '/' + name; this.bags.set(ch.id, bag);
    const at = spot(item.seconds, len, this.spots.get(key)); this.spots.set(key, at);
    return { ch, name, item, at, len: Math.max(1, Math.round(Math.min(len, item.seconds ? item.seconds - at : len) * this.fps)) };
  }
  open(c) {
    if (!c) return null;
    if (c.card) { this.lineup(c); return c; }
    if (c.name) c.src = new Decoder({ input: [...(c.at ? ['-ss', c.at.toFixed(2)] : []), '-i', path.join(c.ch.playlist.dir, c.name)], w: this.w, h: this.h, fps: this.fps, audio: c.item.audio });
    else { c.slides = new Slides({ cfg: { pictures: { ...c.ch.cfg.pictures, shuffle: true } }, w: this.w, h: this.h, fps: this.fps, files: c.ch.slides.files }); c.slides.load(); }
    return c;
  }
  drop(c) { if (!c) return; if (c.src) c.src.stop(); if (c.slides) c.slides.close(); c.gone = true; }
  use(c) { this.drop(this.now); this.now = c; this.n = 0; if (c.ch) this.label(); }
  // When the whole video is on next, on its own channel
  when({ ch, name }) {
    if (!name) return 'On now'; if (ch.showing !== 'videos') return ''; const now = Date.now(), x = ch.playlist.schedule(now, now + 7 * 24 * 3600e3).find((i) => i.kind === 'video' && i.name === name);
    return !x ? '' : x.start <= now ? 'On now' : 'Plays next at ' + clock(x.start);
  }
  label() {
    const c = this.now, title = c.title || c.ch.playlist.title(c.name), when = this.o.next ? this.when(c) : '', key = [c.ch.cfg.name, title, when].join('\n');
    if (key !== c.key) { c.key = key; c.over = this.graphics.clip({ channel: c.ch.cfg.name, title, when }); }
  }
  lineup(c) {
    const now = Date.now(), rows = [];
    for (const ch of this.used()) {
      const name = ch.cfg.name, whole = ch.guide().items[0];
      if (ch.showing !== 'videos') { rows.push({ name, title: whole.title, start: 0, a: 'On now', b: ch.showing === 'pictures' ? 'all day' : 'live', b64: ch }); continue; }
      const p = ch.playlist; for (const x of p.schedule(now, now + 24 * 3600e3).filter((i) => i.kind === 'video').slice(0, 3)) {
        const on = x.start <= now, m = Math.max(1, Math.round((x.end - x.start) / 60e3));
        rows.push({ name, title: p.title(x.name), start: on ? 0 : x.start, a: on ? 'On now' : clock(x.start), b: on ? 'until ' + clock(x.end) : m >= 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${m} min`, file: path.join(p.dir, x.name), seconds: p.items.find((i) => i.name === x.name).seconds });
      }
    }
    // what is on every channel now, then whatever starts soonest
    const list = [...rows.filter((r) => !r.start), ...rows.filter((r) => r.start).sort((a, b) => a.start - b.start)].slice(0, 5), W = Math.round(this.w * 0.111 / 2) * 2, H = Math.round(W * 9 / 32) * 2;
    Promise.all(list.map((r) => r.file ? still(r.file, r.seconds, W, H) : null)).then((pics) => { if (!c.gone) c.frame = this.graphics.lineup(list.map((r, i) => ({ ...r, pic: pics[i] })), W, H); }).catch((e) => { console.error('The coming up list could not be drawn: ' + e.message); c.failed = true; });
  }
  skip() { if (this.now) this.now.len = Math.min(this.now.len, this.n); }
  play() { this.reset(); }
  reset() { this.drop(this.now); this.drop(this.up); this.now = this.up = null; this.n = 0; this.last = null; this.rest = 0; }
  next() {
    const none = { frame: this.last, sound: null };
    if (this.rest > 0) { this.rest--; return none; }
    const c = this.now, left = c ? c.len - this.n : 0;
    if (!this.up && left < 3 * this.fps) { this.up = this.open(this.choose()); if (!this.up && !c) { this.last = null; this.rest = this.fps; return { frame: null, sound: null }; } }
    // the channel was stopped, locked or left out: leave it at once
    const lost = c && c.ch && this.n % this.fps === 0 && !this.used().includes(c.ch), over = c && (c.src && c.src.done || c.failed); if (over && !this.n) this.rest = this.fps;
    if (!c || left <= 0 || over || lost) {
      const u = this.up; if (lost && !u) { this.up = this.open(this.choose()); if (!this.up) this.reset(); return { frame: this.last, sound: null }; }
      if (!u) { if (c) { this.drop(c); this.now = null; } return none; }
      if (u.ch && !this.used().includes(u.ch)) { this.drop(u); this.up = null; return none; }
      const ready = u.card ? u.frame || u.failed : u.src ? u.src.frames.length || u.src.done : u.slides.up || !u.slides.loading && !u.slides.files.length;
      if (!ready && (u.waited = (u.waited || 0) + 1) < 8 * this.fps) return none; this.up = null; if (u.failed || !ready) { this.drop(u); return none; } this.use(u); return this.next_();
    }
    return this.next_();
  }
  next_() {
    const c = this.now; if (c.card) { this.n++; this.last = c.frame; return { frame: c.frame, sound: null }; }
    if (this.n && this.n % (10 * this.fps) === 0) this.label();
    if (c.slides) { const r = c.slides.next(); if (r.frame) { this.n++; this.last = r.frame; } return { frame: this.last, sound: null }; }
    const b = 48000 / this.fps * 4; if (!c.src.ready(b)) return { frame: this.last, sound: null };
    this.last = c.src.frame(); this.n++; const s = c.item.audio ? c.src.sound(b) : null, k = Math.min(this.n, c.len - this.n) / 12;
    if (s && k < 1) for (let i = 0; i < s.length; i += 2) s.writeInt16LE(Math.round(s.readInt16LE(i) * Math.max(0, k)), i);
    return { frame: this.last, sound: s };
  }
  // the names, on top of the clip
  paint(out) { const c = this.now; if (c && c.over && this.n) this.graphics.lay(out, c.over, this.n / c.len); }
  get about() { const c = this.now; return !c ? null : c.card ? { title: 'Coming up list' } : { channel: c.ch.cfg.name, title: c.title || c.ch.playlist.title(c.name) }; }
  close() { this.reset(); }
}
module.exports = { Clips, spot };
