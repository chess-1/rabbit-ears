'use strict';
// How this Mac has been doing: once a minute it notes the processor, the memory and skipped pictures, for the graphs on Home.
// It is four numbers a minute. They stay on this Mac, for a day.
const os = require('os'), fs = require('fs'), { execFile } = require('child_process');
const MIN = 60000, DAY = 1440 * MIN;

class Health {
  constructor({ file, late }) {
    this.file = file; this.late = late; this.list = []; this.cores = os.cpus().length;
    try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(l)) this.list = l.filter((x) => Array.isArray(x) && x.length === 5 && x.every(Number.isFinite) && x[0] <= Date.now() && x[0] > Date.now() - DAY); } catch {}
    this.mark(); this.every = setInterval(() => this.note(), +process.env.HEALTH_EVERY || MIN); this.every.unref();
  }
  mark() { this.was = { t: Date.now(), own: process.cpuUsage(), late: this.late(), mac: this.ticks() }; }
  ticks() { let busy = 0, all = 0; for (const { times: t } of os.cpus()) { const sum = t.user + t.nice + t.sys + t.idle + t.irq; all += sum; busy += sum - t.idle; } return { busy, all }; }
  // One quick look at the list of programs, for the video programs this one started. Nothing else is asked of the Mac
  note() {
    const w = this.was, own = process.cpuUsage(w.own), ms = Date.now() - w.t, mac = this.ticks(), late = this.late(); this.mark();
    const mine = (own.user + own.system) / 1000 / Math.max(1, ms) * 100, whole = (mac.busy - w.mac.busy) / Math.max(1, mac.all - w.mac.all) * 100;
    execFile('ps', ['-axo', 'ppid=,pcpu=,rss='], { timeout: 5000 }, (e, o) => {
      let c = 0, m = process.memoryUsage().rss / 1048576; for (const l of String(o || '').split('\n')) { const [p, x, r] = l.trim().split(/\s+/).map(Number); if (p === process.pid) { c += x || 0; m += (r || 0) / 1024; } }
      const r = (n) => Math.round(n * 10) / 10; this.list.push([Date.now(), r(Math.min(100, whole)), r(Math.min(100, (mine + c) / this.cores)), Math.round(m), Math.max(0, late - w.late)]);
      while (this.list.length && this.list[0][0] < Date.now() - DAY) this.list.shift(); if (this.list.length % 15 === 0) this.save();
    });
  }
  forget() { this.file = ''; clearInterval(this.every); }
  save() { if (this.file) try { fs.writeFileSync(this.file, JSON.stringify(this.list), { mode: 0o600 }); } catch {} }
  // An hour minute by minute, or a day in steps of ten minutes: the middle of each for the processor and memory, all the skipped pictures together
  state(hours) {
    const now = Date.now(), step = hours === 1 ? MIN : 10 * MIN, from = now - hours * 60 * MIN, by = new Map();
    for (const x of this.list) { if (x[0] < from) continue; const k = Math.floor(x[0] / step); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    const mean = (l, i) => Math.round(l.reduce((a, x) => a + x[i], 0) / l.length * 10) / 10;
    return { hours, step, from, now, memory: Math.round(os.totalmem() / 1073741824), points: [...by].map(([k, l]) => [k * step, mean(l, 1), mean(l, 2), mean(l, 3), l.reduce((a, x) => a + x[4], 0)]) };
  }
}
module.exports = { Health };
