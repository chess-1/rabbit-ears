'use strict';
// People who may watch from outside, and at home too when you ask for it. Passwords are kept as scrambled values that can't be turned back, and so are the passes given to their devices.
const crypto = require('crypto'), { promisify } = require('util'), fs = require('fs'), scrypt = promisify(crypto.scrypt);
const DAY = 864e5, DAYS = [30, 90, 180, 365, 0], IDLE = 60 * DAY, HARD = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex'), same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)), id = () => crypto.randomBytes(6).toString('hex');
class No extends Error {}
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);
const userName = (v) => { v = clean(v, 40).toLowerCase(); if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(v)) throw new No('A username needs 3 to 30 letters or numbers, with no spaces.'); return v; };
const goodWord = (w, user) => { w = String(w ?? ''); if (w.length < 10) throw new No('The password needs at least 10 characters.'); if (w.length > 200) throw new No('That password is too long.'); if (w.toLowerCase().includes(user) || new Set(w).size < 5) throw new No('That password is too easy to guess.'); return w; };
const ends = (days) => { days = +days; if (!DAYS.includes(days)) throw new No('Pick how long access lasts.'); return { days, until: days ? Date.now() + days * DAY : 0 }; };
const mail = (v) => { v = clean(v, 120); if (!/^[^\s@<>"',;:?&]{1,64}@[^\s@<>"',;:?&]+\.[^\s@<>"',;:?&.]{2,}$/.test(v)) throw new No('Type an email address like maria@example.com.'); return v; };
const most = (n) => { n = Math.round(+n); if (!(n >= 1 && n <= 5)) throw new No('Pick 1 to 5 devices.'); return n; };
// where someone is: one address, or for the newer kind the block one home gets
const place = (ip) => { ip = String(ip || '').replace(/^::ffff:/, ''); return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; };

class Accounts {
  constructor(file) {
    this.file = file; this.list = []; this.asked = []; this.asks = new Map(); this.tickets = new Map(); this.tries = new Map(); this.log = []; this.busy = 0; this.line = []; this.keys = new Map(); this.dirty = 0;
    try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); this.list = j.accounts || []; this.asked = j.requests || []; } catch (e) { if (e.code !== 'ENOENT') { const keep = file + '.unreadable-' + Date.now(); fs.renameSync(file, keep); console.error('The accounts could not be read, so nobody can sign in. A copy is kept at ' + keep); } }
    this.index(); this.dummy = { salt: crypto.randomBytes(16).toString('hex'), hash: '0'.repeat(64) }; this.timer = setInterval(() => { this.tidy(); if (this.dirty) this.save(); }, 300000); this.timer.unref();
  }
  index() { this.keys.clear(); for (const a of this.list) for (const d of a.devices) this.keys.set(d.key, [a, d]); }
  save() { if (this.gone) return; this.dirty = 0; const t = this.file + '.tmp'; fs.writeFileSync(t, JSON.stringify({ accounts: this.list, requests: this.asked }, null, 1), { mode: 0o600 }); fs.renameSync(t, this.file); }
  tidy() { const now = Date.now(); for (const a of this.list) { const n = a.devices.length; a.devices = a.devices.filter((d) => now - d.used < IDLE); if (a.devices.length !== n) this.dirty = 1; } for (const [k, t] of this.tickets) if (now > t.until) this.tickets.delete(k); for (const [k, t] of this.tries) if (now > t.until) this.tries.delete(k); this.index(); }
  find(i) { const a = this.list.find((x) => x.id === i); if (!a) throw new No('That account was removed.'); return a; }
  why(a) { return a.off ? 'off' : a.until && Date.now() > a.until ? 'over' : ''; }
  free(user, but) { if (this.list.some((x) => x.user === user && x !== but)) throw new No('Someone already has that username.'); return user; }
  async scramble(word) { const salt = crypto.randomBytes(16).toString('hex'); return { salt, hash: await this.work(word, salt) }; }
  // Checking a password is slow on purpose, so only two at a time, and a flood of them is turned away
  async work(word, salt) {
    if (this.busy >= 2) { if (this.line.length >= 20) throw Object.assign(new No('Busy. Try again in a moment.'), { code: 429 }); await new Promise((r) => this.line.push(r)); } this.busy++;
    try { return (await scrypt(String(word).normalize('NFKC'), salt, 32, HARD)).toString('hex'); } finally { this.busy--; const n = this.line.shift(); if (n) n(); }
  }
  async add({ name, user, word, days, devices }) {
    name = clean(name, 60); if (!name) throw new No('Type their real name.'); user = this.free(userName(user)); if (this.list.length >= 200) throw new No('That is the most accounts for now.');
    const e = ends(days), d = most(devices), w = await this.scramble(goodWord(word, user)); this.free(user); const a = { id: id(), name, user, ...w, ...e, most: d, off: false, made: Date.now(), devices: [] }; this.list.push(a); this.save(); return a;
  }
  // What an account may watch. only: nothing means every public channel, otherwise just these, even when none of them is left. The preview is a choice of its own
  pick(i, { channels, preview, all }) { const a = this.find(i); if (channels !== undefined) { const l = [...new Set((Array.isArray(channels) ? channels : []).map(String))].filter((x) => /^[a-z0-9]{1,40}$/.test(x)).slice(0, 50); a.only = l.length ? l : null; } if (preview !== undefined) a.preview = !!preview; if (all !== undefined) a.all = !!all; this.save(); }
  may(a, ch) { return ch === 'preview' ? a.preview !== false : !a.only || a.only.includes(ch); }
  // At home: every channel when you say so, otherwise the same ones as outside. Ticked ones don't have to be public here
  mayHome(a, ch, isPublic) { return !!a.all || (a.only ? a.only.includes(ch) : isPublic); }
  // Being signed in at home and outside are two things: each has its own limit, and a pass for one is no good for the other
  there(a, home) { return a.devices.filter((d) => !!d.home === !!home); }
  // ---- people asking for an account. It is only written down: nothing opens until you say yes
  async request({ name, user, word, email, from }) {
    from = place(from); name = clean(name, 60); if (name.length < 2) throw new No('Type your full name.'); user = userName(user); email = mail(email); word = goodWord(word, user);
    const now = Date.now(), t = this.asks.get(from), full = Object.assign(new No('Too many requests. Try again tomorrow.'), { code: 429 }); if (t && now < t.until && t.n >= 3 || this.asked.length >= 40) throw full; if (this.asks.size > 20000) this.asks.clear(); this.asks.set(from, t && now < t.until ? { ...t, n: t.n + 1 } : { n: 1, until: now + DAY });
    const w = await this.scramble(word); if (this.asked.length >= 40) throw full; this.asked.push({ id: id(), name, user, email, ...w, at: now }); this.note('ask', user, from); this.save();
  }
  approve(i, { days, devices, user }) {
    const r = this.asked.find((x) => x.id === i); if (!r) throw new No('That request was removed.'); const u = this.free(userName(user ?? r.user)), e = ends(days), d = most(devices); if (this.list.length >= 200) throw new No('That is the most accounts for now.');
    const a = { id: id(), name: r.name, user: u, email: r.email, salt: r.salt, hash: r.hash, ...e, most: d, off: false, made: Date.now(), devices: [] }; this.list.push(a); this.asked = this.asked.filter((x) => x !== r); this.save(); return a;
  }
  decline(i) { this.asked = this.asked.filter((x) => x.id !== i); this.save(); }
  outAll() { this.tickets.clear(); for (const a of this.list) a.devices = []; this.index(); this.save(); }
  edit(i, { name, user, email }) { const a = this.find(i); if (name !== undefined) { name = clean(name, 60); if (!name) throw new No('Type their real name.'); a.name = name; } if (user !== undefined) a.user = this.free(userName(user), a); if (email !== undefined) a.email = String(email).trim() ? mail(email) : ''; this.save(); }
  async word(i, word) { const a = this.find(i), w = await this.scramble(goodWord(word, a.user)); Object.assign(a, w); this.drop(a, () => true); }    // a new password signs every device out
  time(i, days) { Object.assign(this.find(i), ends(days)); this.save(); }
  limit(i, n) { const a = this.find(i); a.most = most(n); const keep = new Set([false, true].flatMap((h) => this.there(a, h).sort((x, y) => y.used - x.used).slice(0, a.most))); this.drop(a, (d) => !keep.has(d)); }
  off(i, v) { const a = this.find(i); a.off = !!v; if (a.off) this.drop(a, () => true); else this.save(); }
  remove(i) { const a = this.find(i); this.list = this.list.filter((x) => x !== a); this.index(); this.save(); }
  signOut(i, dev) { this.drop(this.find(i), (d) => d.id === dev); }
  drop(a, which) { a.devices = a.devices.filter((d) => !which(d)); for (const [k, t] of this.tickets) if (t.a === a) this.tickets.delete(k); this.index(); this.save(); }

  note(what, who, from) { this.log.unshift({ at: Date.now(), what, who: clean(who, 40), from }); if (this.log.length > 100) this.log.length = 100; }
  // 8 wrong tries from one place and it is shut out for an hour. 20 on one account, from anywhere, and only places that account has used before may go on.
  count(k, max, wait) { const t = this.tries.get(k); if (!t || Date.now() > t.until) { if (this.tries.size > 20000) this.tries.clear(); this.tries.set(k, { n: 1, until: Date.now() + 900000 }); return; } t.n++; if (t.n >= max && !t.shut) { t.shut = true; t.until = Date.now() + wait; } }
  shut(k) { const t = this.tries.get(k); return t && t.shut && Date.now() < t.until ? Math.ceil((t.until - Date.now()) / 60000) : 0; }
  get blocked() { let n = 0; for (const k of this.tries.keys()) if (k.startsWith('p ') && this.shut(k)) n++; return n; }
  async login({ user, word, from, device, home }) {
    from = place(from); user = clean(user, 40).toLowerCase(); const p = 'p ' + from, u = 'u ' + user, a = this.list.find((x) => x.user === user), r = a ? null : this.asked.findLast((x) => x.user === user), wait = this.shut(p) || this.shut(u) && !(a && a.places && a.places.includes(from)) && this.shut(u);
    if (wait) return { code: 429, error: `Too many tries. Wait ${wait > 1 ? wait + ' minutes' : 'a minute'}.` };
    this.count(p, 8, 3600000); this.count(u, 20, 900000);                                   // counted first, so many at once don't slip through
    const s = a || r || this.dummy, fits = same(await this.work(String(word ?? '').slice(0, 200), s.salt), s.hash), right = fits && !!a; if (fits && r && this.asked.includes(r)) return { code: 403, error: 'Your request is waiting to be approved.' };       // the same work for a name that doesn't exist, so it can't be told apart
    if (!right || !this.list.includes(a)) { this.note('wrong', user, from); return { code: 401, error: 'That username or password is not right.' }; }
    this.tries.delete(p); const t = this.tries.get(u); if (t) t.n--;
    const why = this.why(a); if (why) { this.note(why, user, from); return { code: 403, error: why === 'off' ? 'This account is turned off.' : 'This account has ended.' }; }
    a.places = [from, ...(a.places || []).filter((x) => x !== from)].slice(0, 5); this.tidy();
    const have = this.there(a, home); if (have.length >= a.most) { const k = crypto.randomBytes(24).toString('base64url'); this.tickets.set(hash(k), { a, device, from, home, until: Date.now() + 300000 }); this.note('full', user, from); return { code: 409, ticket: k, most: a.most, devices: have.map((d) => ({ id: d.id, name: d.name, used: d.used, now: this.on(d) })) }; }
    return this.enter(a, device, from, home);
  }
  // Too many devices: the password was right, so one of the others can be signed out from here
  swap({ ticket, id: dev, from, home }) {
    const k = hash(String(ticket || '')), t = this.tickets.get(k); this.tickets.delete(k); if (!t || Date.now() > t.until || t.from !== place(from) || !!t.home !== !!home || !this.list.includes(t.a) || this.why(t.a)) return { code: 401, error: 'That took too long. Sign in again.' };
    const have = this.there(t.a, home); if (have.length >= t.a.most) { if (!have.some((d) => d.id === dev)) return { code: 401, error: 'That device was signed out already. Sign in again.' }; this.signOut(t.a.id, dev); } return this.enter(t.a, t.device, t.from, home);
  }
  enter(a, device, from, home) { if (this.there(a, home).length >= a.most) return { code: 401, error: 'Sign in again.' }; const token = crypto.randomBytes(32).toString('base64url'), d = { id: id(), key: hash(token), name: clean(device, 60) || 'A device', made: Date.now(), used: Date.now() }; if (home) d.home = true; a.devices.push(d); this.index(); this.save(); this.note('in', a.user, from); return { code: 200, token, until: a.until }; }
  // Asked on every request, so turning an account off works at once
  check(token, home) { if (!token || token.length > 100) return null; const e = this.keys.get(hash(token)); if (!e || !!e[1].home !== !!home || this.why(e[0])) return null; const now = Date.now(); if (now - e[1].used > IDLE) return null; if (now - e[1].used > 60000) { e[1].used = now; this.dirty = 1; } return { a: e[0], d: e[1] }; }
  leave(token) { const e = this.keys.get(hash(String(token || ''))); if (e) this.drop(e[0], (d) => d === e[1]); }
  on(d) { return d.ch && Date.now() - d.at < 15000 ? d.ch : ''; }
  state(nameOf) {
    const today = new Date().setHours(0, 0, 0, 0); let on = 0; const list = this.list.map((a) => ({ id: a.id, name: a.name, user: a.user, email: a.email || '', only: a.only || null, all: !!a.all, preview: a.preview !== false, days: a.days, until: a.until, most: a.most, off: a.off, why: this.why(a), devices: a.devices.map((d) => { const ch = this.on(d); if (ch) on++; return { id: d.id, name: d.name, home: !!d.home, used: d.used, now: ch && nameOf(ch) }; }) }));
    return { requests: this.asked.map((r) => ({ id: r.id, name: r.name, user: r.user, email: r.email, at: r.at, taken: this.list.some((a) => a.user === r.user) })), list, on, wrong: this.log.filter((x) => x.what === 'wrong' && x.at >= today).length, blocked: this.blocked, log: this.log.slice(0, 40) };
  }
  forget() { this.gone = true; clearInterval(this.timer); }
}
module.exports = { Accounts, No, place };
