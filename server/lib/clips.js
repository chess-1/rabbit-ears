'use strict';
// The Preview channel: short pieces from the other channels, chosen as it goes.
// It answers the same calls as the video list, so the mixer doesn't care which one it is playing.
const path = require('path'), { Decoder } = require('./decoder'), { Slides, render } = require('./slides'), { still } = require('./playlist');
const ONLY = 'Only on Apple Vision Pro';            // a spatial channel's clips are shown flat here, with this beside the name
const mix = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const clock = (t) => { const d = new Date(t), hm = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); return whichDay(d) ? whichDay(d) + ' ' + hm : hm; };
const whichDay = (d) => { const n = new Date(), day = (x) => Math.round(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 864e5), away = day(d) - day(n); return away < 1 || d - n < 6 * 3600e3 ? '' : away === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', away < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' }); };
// Plays at 8:30 PM, plays tomorrow at 3:00 PM, plays Friday at 3:00 PM, plays Jan 9 at 3:00 PM
const plays = (t) => { const d = new Date(t), w = whichDay(d); return `Plays ${w ? (/\d/.test(w) ? 'on ' : '') + w + ' at' : 'next at'} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };
// Anywhere in the video that leaves room for the clip, and well away from where the last one began.
function spot(seconds, len, before, random = Math.random) {
  const room = seconds - len; if (room <= 1) return 0; let best = random() * room; if (before === undefined) return best;
  for (let i = 0; i < 4; i++) { const t = random() * room; if (Math.abs(t - before) > Math.abs(best - before)) best = t; } return best;
}

// A small picture out of a whole frame, for the list
function mini(f, W, H, w, h) {
  const o = new Uint8Array(w * h * 4), S = W * H; for (let y = 0, k = 0; y < h; y++) for (let x = 0; x < w; x++, k += 4) {
    const X = (x + 0.5) * W / w | 0, Y = (y + 0.5) * H / h | 0, q = (Y >> 1) * W / 2 + (X >> 1), t = Y * W + X, l = 1.164 * ((f[t] + f[t - 2] + f[t - 2 * W] + f[t - 2 * W - 2]) / 4 - 16), u = f[S + q] - 128, v = f[S * 1.25 + q] - 128, c = (n) => Math.max(0, Math.min(255, n));
    o[k] = c(l + 1.793 * v); o[k + 1] = c(l - 0.213 * u - 0.533 * v); o[k + 2] = c(l + 2.112 * u); o[k + 3] = 255; }
  return o;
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
      if (this.o.lineup && this.since >= Math.max(3, all.length)) { this.since = 0; return { card: true, len: this.o.list * this.fps }; }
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
    if (c.name) c.src = new Decoder({ input: [...(c.at ? ['-ss', c.at.toFixed(2)] : []), '-i', path.join(c.ch.playlist.dir, c.name)], w: this.w, h: this.h, fps: this.fps, audio: c.item.audio, big: c.item.big });
    else { c.slides = new Slides({ cfg: { pictures: { ...c.ch.cfg.pictures, shuffle: true } }, w: this.w, h: this.h, fps: this.fps, files: c.ch.slides.files }); c.slides.load(); }
    return c;
  }
  drop(c) { if (!c) return; if (c.src) c.src.stop(); if (c.slides) c.slides.close(); c.gone = true; }
  get left() { return 99; }                                            // clips fade their own sound
  use(c) { this.scene = (this.scene || 0) + 1; if (c.card) c.haze = this.graphics.haze(this.last, this.lift); this.drop(this.now); this.now = c; this.n = 0; if (c.ch) this.label(); }
  // When the whole video is on next, on its own channel
  when({ ch, name }) {
    if (!name) return 'On now'; if (ch.showing !== 'videos') return ''; const now = Date.now(), x = ch.playlist.schedule(now, now + 60 * 864e5, 4000).find((i) => i.kind === 'video' && i.name === name);
    return !x ? '' : x.start <= now ? 'On now' : plays(x.start);
  }
  label() {
    const c = this.now, title = c.title || c.ch.playlist.title(c.name), when = this.o.next ? this.when(c) : '', only = c.ch.spatial ? ONLY : '', place = this.o.place, side = this.graphics.side(c.bars = this.bars), key = [c.ch.cfg.name, title, when, only, place, side, this.graphics.brand].join('\n');
    if (key !== c.key) { c.key = key; c.over = this.graphics.clip({ channel: c.ch.cfg.name, title, when, only, place, side }); }
  }
  // One line for every channel, in guide order: what is on, and what comes after it.
  lineup(c) {
    const now = Date.now(), W = Math.round(this.w * 0.28 / 2) * 2, H = Math.round(W * 9 / 32) * 2;
    const rows = this.used().map((ch) => {
      const name = ch.cfg.name + (ch.spatial ? ', only on Apple Vision Pro' : ''); if (ch.showing !== 'videos') return { name, title: ch.guide().items[0].title, a: 'On now', b: ch.showing === 'pictures' ? 'All day' : 'Live', then: '', own: ch.id };
      const p = ch.playlist, [x, y] = p.schedule(now, now + 60 * 864e5, 6).filter((i) => i.kind === 'video'); if (!x) return null; const on = x.start <= now;
      return { name, title: p.title(x.name), a: on ? 'On now' : clock(x.start), b: on ? 'until ' + clock(x.end) : 'until ' + clock(x.end), then: y && y.name !== x.name ? `Then ${p.title(y.name)} at ${clock(y.start)}` : '', file: path.join(p.dir, x.name), seconds: x && p.items.find((i) => i.name === x.name).seconds };
    }).filter(Boolean);
    // a few pictures at a time, so ten channels don't all read their videos at once
    const sig = JSON.stringify(rows.map((r) => ({ ...r, file: '' }))); if (c.sig === sig) return; c.sig = sig;          // nothing on it has changed
    const pics = []; let n = 0; const work = async () => { while (n < rows.length) { const i = n++; if (rows[i].file) pics[i] = await still(rows[i].file, rows[i].seconds, W, H); else if (rows[i].own) pics[i] = await this.glance(rows[i].own, W, H).catch(() => null); } };
    Promise.all([work(), work(), work()]).then(() => { if (!c.gone) c.frame = this.graphics.lineup(rows.map((r, i) => ({ ...r, pic: pics[i] })), W, H); }).catch((e) => { console.error('The coming up list could not be drawn: ' + e.message); c.failed = true; });
  }
  // A channel of pictures shows its first one, and a camera what it sees now
  async glance(id, w, h) {
    const ch = this.used().find((c) => c.id === id); if (!ch) return null; const cam = ch.mixer.camera; if (ch.showing !== 'pictures') return cam && cam.last ? mini(cam.last, this.w, this.h, w, h) : null;
    const f = ch.slides.last || ch.slides.files[0] && await render(ch.slides.files[0], this.w, this.h); return f ? mini(f, this.w, this.h, w, h) : null;
  }
  get hungry() { const s = this.now && this.now.src; return !!s && !s.done && s.frames.length < 2; }
  skip() { if (this.now) this.now.len = Math.min(this.now.len, this.n); }
  play() { this.reset(); }
  reset() { this.drop(this.now); this.drop(this.up); this.now = this.up = null; this.n = 0; this.last = null; this.rest = 0; }
  next() {
    const none = { frame: this.last, sound: null };
    if (this.rest > 0) { this.rest--; return none; }
    const c = this.now, left = c ? c.len - this.n : 0;
    if (!this.up && left < 5 * this.fps) { this.up = this.open(this.choose()); if (!this.up && !c) { this.last = null; this.rest = this.fps; return { frame: null, sound: null }; } }
    // the channel was stopped, locked or left out: leave it at once
    const lost = c && c.ch && this.n % this.fps === 0 && !this.used().includes(c.ch), over = c && (c.src && (c.src.done || c.src.starve > 45) || c.failed); if (over && !this.n) this.rest = this.fps;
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
    const c = this.now; if (c.card) { this.n++; if (this.n % (30 * this.fps) === 0) this.lineup(c); this.last = this.graphics.roll(c.frame, c.haze, this.n / this.fps, this.cfg); return { frame: this.last, sound: null }; }
    if (this.n && (this.n % (10 * this.fps) === 0 || c.bars !== this.bars || c.brand !== this.graphics.brand)) { c.brand = this.graphics.brand; this.label(); }
    if (c.slides) { const r = c.slides.next(); if (r.frame) { this.n++; this.last = r.frame === c.raw && r.frame !== c.slides.buf && this.lift === this.bars ? this.last : this.up_(c.raw = r.frame); } return { frame: this.last, sound: null }; }
    const b = 48000 / this.fps * 4; if (!c.src.ready(b)) return { frame: this.last, sound: null };
    this.last = this.up_(c.src.frame()); this.n++; const s = c.item.audio ? c.src.sound(b) : null, k = Math.min(this.n, c.len - this.n) / 12;
    if (s && k < 1) for (let i = 0; i < s.length; i += 2) s.writeInt16LE(Math.round(s.readInt16LE(i) * Math.max(0, k)), i);
    return { frame: this.last, sound: s };
  }
  // the ticker and message get their own room under the clip
  get bars() { return this.graphics.bars(this.cfg); }
  up_(f) { this.lift = this.bars; return this.graphics.raise(f, this.lift); }
  // the names, on top of the clip
  paint(out) { const c = this.now; if (!c || c.card || !this.n) return; if (c.over) this.graphics.lay(out, c.over, this.graphics.bars(this.cfg)); this.graphics.layBadge(out, this.o.place); }
  get about() { const c = this.now; return !c ? null : c.card ? { title: 'Coming up list' } : { channel: c.ch.cfg.name, title: c.title || c.ch.playlist.title(c.name) }; }
  close() { this.reset(); }
}
module.exports = { Clips, spot, plays };
