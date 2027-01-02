'use strict';
// A small moving picture of what a channel is playing, for the control room, without making the channel itself: a spatial channel's videos
// go to the headset as they are, and a channel nobody watches rests. Only while someone looks, and in step with the clock.
const path = require('path'), { Decoder } = require('./decoder'), { chip, loudness } = require('./mixer');
const FPS = 30, W = 640, H = 360, BYTES = 48000 / FPS * 4;
let gate = 0;      // a wall of them is opened one after the other, so they don't all start in the same moment

class Peek {
  constructor(ch, { w = W, h = H, sound = false } = {}) { this.ch = ch; this.w = w; this.h = h; this.sound = sound; this.level = 0; this.last = null; this.dec = null; this.key = ''; this.n = 0; this.asked = performance.now(); this.timer = setInterval(() => { if (performance.now() - this.asked > 3000) this.close(); }, 1000); }
  // where the channel is this moment, in seconds. The playlist moves on twice a second, so what has gone by since is added
  get at() { const c = this.ch; return c.playlist.played / c.fps + (performance.now() - c.since) / 1000; }
  // If the video chip hung a moment ago, it is left to the channels people watch
  open(item) { this.starve = 0; this.level = 0; if (this.dec) this.dec.stop(); this.from = Math.max(0, Math.min(this.at + 0.4, item.seconds - 1)); this.n = 0; this.t0 = 0; this.heard = this.sound && item.audio; this.dec = new Decoder({ input: ['-ss', this.from.toFixed(2), '-i', path.join(this.ch.playlist.dir, item.name)], w: this.w, h: this.h, fps: FPS, audio: this.heard, big: item.big && Date.now() >= chip.until, quiet: this.sound }); }
  frame() {
    const p = this.ch.playlist, t = performance.now(); this.asked = t; if (this.ch.mixer.status !== 'live' || p.wait || !p.cur) { if (this.dec) { this.dec.stop(); this.dec = null; } this.key = ''; return null; }
    const item = p.items.find((x) => x.name === p.cur); if (!item) return this.last; const key = p.scene + '|' + p.cur;
    if (this.key !== key) { if (this.sound && t < gate) return this.last; gate = t + 120; this.key = key; this.open(item); }
    const d = this.dec; if (!d) return this.last;
    if (!d.frames.length) { if (!d.ended && ++this.starve > 240 && this.hung !== key) { this.hung = key; this.open(item); return this.last; } if (this.t0 && !d.ended && t - this.t0 > (this.n + 1) * 1000 / FPS + 500) this.t0 = t - this.n * 1000 / FPS; return this.last; }          // it can't keep up: carry on from here, smoothly
    this.starve = 0; if (!this.t0) this.t0 = t; let due = (t - this.t0) * FPS / 1000; if (this.sound) { const off = due - this.n; due = off > 2.5 ? this.n + 1 : off > -1.5 ? this.n : -1; }      // the console asks thirty times a second: one each time, and only a correction now and then
    while (this.n <= due && d.frames.length) { this.last = d.frame(); this.n++; if (this.heard) this.level = loudness(d.sound(BYTES)); }
    if (Math.abs(this.from + this.n / FPS - this.at) > 6 && t - this.t0 > 3000) this.open(item);
    return this.last;
  }
  close() { clearInterval(this.timer); if (this.dec) this.dec.stop(); this.dec = null; this.last = null; if (this.ch.peek === this) this.ch.peek = null; if (this.ch.small === this) this.ch.small = null; }
}
module.exports = { Peek, W, H };
