'use strict';
// Who watched what, for the Metrics on Home. For each day: who watched at home, who watched from outside, and for each channel
// how many views and for how long. A person is kept as a short code made with this server's own secret, never as a name or an address.
// It stays on this Mac, for a little over a year.
const fs = require('fs'), crypto = require('crypto');
const GAP = 45000, ENOUGH = +process.env.COUNT_AFTER || 60000, KEEP = 400, pad = (n) => String(n).padStart(2, '0');
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }, at = (y, m, d) => new Date(y, m, d, 12).getTime(), list = (l) => Array.isArray(l) ? l.filter((x) => /^[0-9a-f]{12}$/.test(x)) : [];

class Counts {
  constructor({ file, secret }) {
    this.file = file; this.secret = secret; this.days = new Map(); this.open = new Map(); this.dirty = false;
    try { for (const [k, x] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')).days)) if (/^\d{4}-\d\d-\d\d$/.test(k)) { const ch = {}; for (const [id, v] of Object.entries(x.ch || {})) if (/^[a-z0-9]{1,40}$/.test(id) && Array.isArray(v) && v.every(Number.isFinite)) ch[id] = [v[0], v[1]]; this.days.set(k, { in: new Set(list(x.in)), out: new Set(list(x.out)), ch }); } } catch {}
    this.every = setInterval(() => { this.tidy(); this.save(); }, 60000); this.every.unref();
  }
  code(who) { return crypto.createHmac('sha256', this.secret).update('watching ' + who).digest('hex').slice(0, 12); }
  day(t) { const k = dayOf(t); let d = this.days.get(k); if (!d) this.days.set(k, d = { in: new Set(), out: new Set(), ch: {} }); return d; }
  // Called every few seconds for each device that is watching. It counts after a minute on the same channel, so flicking past is not a view
  seen(ch, device, person, home, now = Date.now()) {
    const k = ch + ' ' + device; let s = this.open.get(k); if (!s || now - s.last > GAP) { if (!s && this.open.size > 5000) return; this.open.set(k, s = { from: now, last: now, view: false }); }
    const ms = now - s.last; s.last = now; if (!s.view && now - s.from < ENOUGH) return;
    const d = this.day(now), c = Object.hasOwn(d.ch, ch) ? d.ch[ch] : d.ch[ch] = [0, 0]; if (!s.view) { s.view = true; c[0]++; c[1] += (now - s.from) / 1000; } else c[1] += ms / 1000;
    d[home ? 'in' : 'out'].add(this.code(person)); this.dirty = true;
  }
  tidy() { const now = Date.now(), old = dayOf(now - KEEP * 864e5); for (const [k, s] of this.open) if (now - s.last > GAP) this.open.delete(k); for (const k of this.days.keys()) if (k < old) this.days.delete(k); }
  drop(ch) { for (const d of this.days.values()) delete d.ch[ch]; this.dirty = true; }
  forget() { this.file = ''; clearInterval(this.every); }
  save() { if (!this.file || !this.dirty) return; const o = {}; for (const [k, d] of this.days) { const ch = {}; for (const [id, v] of Object.entries(d.ch)) ch[id] = [v[0], Math.round(v[1])]; o[k] = { in: [...d.in], out: [...d.out], ch }; } try { const t = this.file + '.new'; fs.writeFileSync(t, JSON.stringify({ days: o }), { mode: 0o600 }); fs.renameSync(t, this.file); this.dirty = false; } catch {} }
  // Days for a week or a month, weeks for 90 days and six months, and months for a year. Each person counts once in each of them
  state(span, names, now = Date.now()) {
    const t = new Date(now), y = t.getFullYear(), m = t.getMonth(), d = t.getDate(), by = span <= 30 ? 'day' : span < 365 ? 'week' : 'month', parts = [], first = [...this.days.keys()].sort()[0];
    if (by === 'month') for (let i = 11; i >= 0; i--) parts.push([at(y, m - i, 1), at(y, m - i + 1, 0)]); else { const n = by === 'day' ? 1 : 7, c = Math.round(span / n); for (let i = c - 1; i >= 0; i--) parts.push([at(y, m, d - i * n - n + 1), at(y, m, d - i * n)]); }
    const sum = new Map(), points = parts.map(([a, b]) => { const from = dayOf(a), to = dayOf(b), i = new Set(), o = new Set(); for (const [k, x] of this.days) if (k >= from && k <= to) { x.in.forEach((p) => i.add(p)); x.out.forEach((p) => o.add(p)); for (const [id, v] of Object.entries(x.ch)) { const s = sum.get(id) || [0, 0]; sum.set(id, [s[0] + v[0], s[1] + v[1]]); } } return first && to >= first ? [a, i.size, o.size] : [a, null, null]; });
    return { span, by, points, channels: [...sum].filter(([id]) => names.has(id)).map(([id, [views, seconds]]) => ({ id, name: names.get(id), views, seconds: Math.round(seconds) })).sort((a, b) => b.views - a.views || b.seconds - a.seconds) };
  }
}
module.exports = { Counts };
