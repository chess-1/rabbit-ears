'use strict';
// The commercials: one folder of short clips for every channel. They are looked at, never moved or changed.
const fs = require('fs'), path = require('path'), { probe } = require('./decoder'), { TYPES } = require('./playlist');
const MOST = 3000;

class Ads {
  constructor({ file }) { this.file = file; this.dir = ''; this.items = new Map(); this.played = new Map(); this.n = 0; this.state = 'none'; try { for (const [f, k] of JSON.parse(fs.readFileSync(file, 'utf8'))) { if (typeof f === 'string' && Number.isFinite(k)) { this.played.set(f, k); this.n = Math.max(this.n, k); } } } catch {} }
  use(dir) { if (dir === this.dir) return; this.dir = dir; this.items = new Map(); this.state = dir ? 'reading' : 'none'; clearInterval(this.every); this.scan(); if (dir) { this.every = setInterval(() => this.scan(), +process.env.ADS_SCAN || 30000); this.every.unref(); } }
  // The folder and the folders inside it
  *walk(dir, deep = 0) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const f = path.join(dir, e.name); if (e.isDirectory()) { if (deep < 4) try { yield* this.walk(f, deep + 1); } catch {} } else if (e.isFile() && TYPES.has(path.extname(e.name).toLowerCase())) yield f; } }
  async scan() {
    if (!this.dir || this.scanning) return; this.scanning = true; const dir = this.dir;
    try {
      const have = []; for (const f of this.walk(dir)) { have.push(f); if (have.length >= MOST) break; } const set = new Set(have); for (const f of this.items.keys()) if (!set.has(f)) this.items.delete(f);
      for (const f of have) {
        let s; try { s = fs.statSync(f); } catch { continue; } const key = s.size + ':' + s.mtimeMs, was = this.items.get(f); if (was && was.key === key || Date.now() - s.mtimeMs < 4000) continue;       // one that is still being copied waits for the next look
        const p = await probe(f); if (this.dir !== dir) break; this.items.set(f, { file: f, key, seconds: p.seconds, audio: p.audio, big: p.big, bad: !p.ok || !(p.seconds >= 1) });
      }
      if (this.dir === dir) this.state = 'ok';
    } catch { if (this.dir === dir) { this.state = 'gone'; this.items.clear(); } }
    this.scanning = false; if (this.dir !== dir) this.scan();
  }
  get good() { return [...this.items.values()].filter((i) => !i.bad); }
  // A random one that fits in this many seconds. Ones that have not played come first. After that it is one of those that played longest ago, so the same few don't keep coming back.
  // Every channel shares the list, so two channels don't show the same ones either. any: nothing fits, take one and cut it short
  pick(room, any) {
    const all = this.good, fit = all.filter((i) => i.seconds <= room), l = fit.length ? fit : any ? all : []; if (!l.length) return null; const at = (i) => this.played.get(i.file) || 0;
    let pool = l.filter((i) => !at(i)); if (!pool.length) pool = l.sort((a, b) => at(a) - at(b)).slice(0, Math.ceil(l.length / 2)); if (pool.length > 1) pool = pool.filter((i) => at(i) !== this.n || !this.n);
    const i = pool[Math.floor(Math.random() * pool.length)]; this.played.set(i.file, ++this.n); this.save(); return i;
  }
  save() { if (!this.file) return; clearTimeout(this.soon); this.soon = setTimeout(() => { if (this.file) try { fs.writeFileSync(this.file, JSON.stringify([...this.played].filter(([f]) => this.items.has(f))), { mode: 0o600 }); } catch {} }, 2000); this.soon.unref(); }
  forget() { this.file = ''; this.use(''); this.played.clear(); }
}
module.exports = { Ads };
