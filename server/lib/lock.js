'use strict';
// Locked channels. The PIN is kept as a scrambled value, and a device that got it right is given a pass that lasts a year.
const crypto = require('crypto'), { promisify } = require('util'), scrypt = promisify(crypto.scrypt);
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const okPin = (p) => /^\d{4}$/.test(p);
async function setPin(lock, pin) { lock.salt = crypto.randomBytes(16).toString('hex'); lock.hash = (await scrypt(pin, lock.salt, 32)).toString('hex'); newPass(lock); }
const newPass = (lock) => { lock.version = crypto.randomBytes(8).toString('hex'); };   // every device has to enter the PIN again
const pass = (server, c) => crypto.createHmac('sha256', server.secret).update(c.id + ':' + c.lock.version).digest('hex');

// Four digits can be guessed, so wrong tries run out: 5 for one device a minute and 15 an hour, 30 for a channel in 5 minutes and 60 an hour. Trying them all would take a week of nights, not one.
const tries = new Map();
function left(key, most, ms) { const t = tries.get(key); if (!t || Date.now() > t.until) { tries.set(key, { n: 0, until: Date.now() + ms }); return 0; } return t.n >= most ? Math.ceil((t.until - Date.now()) / 1000) : 0; }
async function tryPin(server, c, pin, who) {
  const a = c.id + ' ' + who, day = a + ' long', all = c.id + ' long', wait = Math.max(left(a, 5, 60000), left(c.id, 30, 300000), left(day, 15, 3600000), left(all, 60, 3600000)); if (wait) return { wait };
  const keys = [a, c.id, day, all]; for (const k of keys) tries.get(k).n++;                                                // counted first, so many at once don't slip through
  if (!okPin(pin) || !same((await scrypt(pin, c.lock.salt, 32)).toString('hex'), c.lock.hash)) { if (tries.size > 5000) for (const [k, t] of tries) if (Date.now() > t.until) tries.delete(k); return { wrong: true }; }
  tries.delete(a); tries.delete(day); for (const k of [c.id, all]) { const t = tries.get(k); if (t) t.n--; } return { pass: pass(server, c) };
}
const cookie = (req, name) => { for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return ''; };
const mayWatch = (server, c, req) => !c.lock.on || same(cookie(req, 're_' + c.id), pass(server, c));
module.exports = { okPin, setPin, newPass, tryPin, mayWatch };
