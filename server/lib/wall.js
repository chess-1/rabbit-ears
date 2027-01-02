'use strict';
// Every channel at once, for the console. The small pictures of all of them go down one line, so a wall of live video costs
// the browser one connection and no video players, and costs this Mac no streams.
const { shrink } = require('./mixer');
const W = 480, H = 270, SIZE = W * H * 3 / 2, HEAD = 24, FPS = 30, FACTS = 0xffff;

class Wall {
  constructor(o) { Object.assign(this, o); this.lines = new Set(); this.pool = []; this.slots = new Map(); this.next = 0; }
  add(req, res) {
    req.socket.setNoDelay(true); res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' }); res.flushHeaders();
    // quiet: its window is covered or minimized, and only wants the facts
    const line = { res, had: new Map(), own: /[?&]window=1/.test(req.url), quiet: /[?&]quiet=1/.test(req.url) }; this.lines.add(line); res.on('error', () => {}); res.on('close', () => { this.lines.delete(line); if (!this.lines.size) this.stop(); });
    if (!this.timer) { this.at = performance.now(); this.told = 0; this.was = null; this.go(); } else this.told = 0;
  }
  // The console's own window is asked to come to the front, or to close. False if there is none
  raise() { if (![...this.lines].some((l) => l.own && !l.res.destroyed)) return false; this.front = (this.front || 0) + 1; this.tell(); return true; }
  bye() { if (this.timer) { this.over = true; this.tell(); } }
  stop() { clearTimeout(this.timer); this.timer = null; this.pool = []; for (const c of this.channels()) c.unpeek(); }
  slot(id) { if (!this.slots.has(id)) this.slots.set(id, this.next++); return this.slots.get(id); }
  go() {
    const t = performance.now(); if (t - this.at > 500) this.at = t; this.timer = setTimeout(() => this.go(), Math.max(1, (this.at += 1000 / FPS) - t));
    try { if (Date.now() - this.told >= 1000) this.tell(); if (this.hidden() || [...this.lines].every((l) => l.quiet)) { for (const c of this.channels()) c.unpeek(); return; } for (const c of this.channels()) this.show(c); } catch (e) { console.error('The console: ' + e.message); }
  }
  head(b, slot, w, h, n, level) { b.writeUInt32LE(slot, 0); b.writeUInt32LE(w, 4); b.writeUInt32LE(h, 8); b.writeUInt32LE(n, 12); b.writeUInt32LE(Math.round(performance.now()) >>> 0, 16); b.writeUInt32LE(level, 20); return b; }
  show(c) {
    const x = c.glimpse(W, H), k = this.slot(c.id); if (!x) return; let b = null;
    for (const l of this.lines) {
      const had = l.had.get(k); if (l.quiet || l.res.writableLength > 2e6) continue;                                   // the window is behind: it gets the next one
      if (had && had.id === x.id) { if (had.level !== x.level) { had.level = x.level; l.res.write(this.head(Buffer.allocUnsafe(HEAD), k, 0, 0, 0, x.level)); } continue; }
      l.had.set(k, { id: x.id, level: x.level });
      if (!b) { b = this.pool.pop() || Buffer.allocUnsafeSlow(HEAD + SIZE); b.uses = 0; this.head(b, k, W, H, SIZE, x.level); (x.w === W ? x.f : shrink(x.f, x.w, x.h, W, H)).copy(b, HEAD); }
      b.uses++; l.res.write(b, () => { if (!--b.uses && this.pool.length < 24) this.pool.push(b); });
    }
  }
  // Once a second: names, times and numbers
  tell() {
    const now = Date.now(), cpu = this.load(), sent = this.sent(), w = this.was; this.told = now;
    if (!w || now - w.now > 900) { if (w) { this.mac = Math.round((cpu.busy - w.cpu.busy) / Math.max(1, cpu.all - w.cpu.all) * 100); (this.rates ||= []).push((sent - w.sent) * 8 / 1e6 / ((now - w.now) / 1000)); if (this.rates.length > 5) this.rates.shift(); } this.was = { now, cpu, sent }; }
    const o = this.facts(), r = this.rates || []; o.now = now; o.front = this.front || 0; o.over = this.over; o.mac = this.mac ?? null; o.mbps = r.reduce((a, b) => a + b, 0) / Math.max(1, r.length); for (const x of o.rows) x.slot = this.slot(x.id);
    const j = Buffer.from(JSON.stringify(o)), b = Buffer.allocUnsafe(HEAD + j.length); this.head(b, FACTS, 0, 0, j.length, 0); j.copy(b, HEAD); for (const l of this.lines) l.res.write(b);
  }
}
module.exports = { Wall, W, H };
