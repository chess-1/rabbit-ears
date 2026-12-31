'use strict';
// A small moving picture of a spatial channel for the control room. Its videos go to the headset as they are, so there is
// nothing to look at here unless we make it: only while someone looks, and in step with what the channel is playing.
const path = require('path'), { Decoder } = require('./decoder');
const FPS = 30, W = 640, H = 360;

class Peek {
  constructor(ch) { this.ch = ch; this.last = null; this.dec = null; this.key = ''; this.n = 0; this.asked = 0; this.timer = setInterval(() => { if (performance.now() - this.asked > 3000) this.close(); }, 1000); }
  // where the channel is this moment, in seconds. The playlist moves on twice a second, so what has gone by since is added
  get at() { const c = this.ch; return c.playlist.played / c.fps + (performance.now() - c.since) / 1000; }
  open(item) { this.starve = 0; if (this.dec) this.dec.stop(); this.from = Math.max(0, Math.min(this.at + 0.4, item.seconds - 1)); this.n = 0; this.t0 = 0; this.dec = new Decoder({ input: ['-ss', this.from.toFixed(2), '-i', path.join(this.ch.playlist.dir, item.name)], w: W, h: H, fps: FPS, audio: false, big: item.big }); }
  frame() {
    const p = this.ch.playlist, t = performance.now(); this.asked = t; if (this.ch.mixer.status !== 'live' || p.wait || !p.cur) { if (this.dec) { this.dec.stop(); this.dec = null; } this.key = ''; return null; }
    const item = p.items.find((x) => x.name === p.cur); if (!item) return this.last; const key = p.scene + '|' + p.cur;
    if (this.key !== key) { this.key = key; this.open(item); }
    const d = this.dec; if (!d) return this.last;
    if (!d.frames.length) { if (!d.ended && ++this.starve > 240 && this.hung !== key) { this.hung = key; this.open(item); return this.last; } if (this.t0 && !d.ended && t - this.t0 > (this.n + 1) * 1000 / FPS + 500) this.t0 = t - this.n * 1000 / FPS; return this.last; }          // it can't keep up: carry on from here, smoothly
    this.starve = 0; if (!this.t0) this.t0 = t; const due = Math.floor((t - this.t0) * FPS / 1000); while (this.n <= due && d.frames.length) { this.last = d.frame(); this.n++; }
    if (Math.abs(this.from + this.n / FPS - this.at) > 6 && t - this.t0 > 3000) this.open(item);
    return this.last;
  }
  close() { clearInterval(this.timer); if (this.dec) this.dec.stop(); this.dec = null; this.last = null; if (this.ch.peek === this) this.ch.peek = null; }
}
module.exports = { Peek, W, H };
