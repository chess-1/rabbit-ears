'use strict';
// Only the Rabbit Ears apps may watch, when that is turned on. An app proves what it is: the server makes up a word, the app signs it with a key
// that only the apps carry, and gets a pass for a month. A browser has no such key. The half that is here can check a signature, not make one.
const crypto = require('crypto');
const KEY = crypto.createPublicKey(process.env.APP_KEY || '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEvH68PTAKwMfca3qU8g0gnpi2FevJ\n9/dVTbGs/TMx/zPBhhteu8Y3cCsSwEfKRXPiD0cnxo5DxnrW2lq80org+w==\n-----END PUBLIC KEY-----\n');
const MONTH = 30 * 86400, WAIT = 60000, MOST = 2000, SAY = 'Rabbit Ears, this is the app: ';
const SIGN = crypto.randomBytes(32), stamp = (t) => crypto.createHmac('sha256', SIGN).update('word ' + t).digest('hex').slice(0, 32);
const words = new Map();                                    // used ones. A word carries its own time and mark, so nobody can push others' out by asking for many. Each is good once and for a minute
const cookie = (req, name) => { for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return ''; };
const mark = (S, until) => crypto.createHmac('sha256', S.secret).update('app:' + until).digest('hex');
const pass = (S) => { const until = Math.floor(Date.now() / 1000) + MONTH; return `${until}.${mark(S, until)}`; };
function ok(S, req) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(cookie(req, 're_app')); if (!m || +m[1] * 1000 < Date.now()) return false;
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(mark(S, +m[1])));
}
function word() { const t = crypto.randomBytes(8).toString('hex') + Date.now().toString(16).padStart(12, '0'); return t + stamp(t); }
function use(n) { if (!/^[0-9a-f]{60}$/.test(n) || !crypto.timingSafeEqual(Buffer.from(n.slice(28)), Buffer.from(stamp(n.slice(0, 28))))) return false; const at = parseInt(n.slice(16, 28), 16), now = Date.now(); if (now - at > WAIT || at > now + 1000 || words.has(n)) return false; if (words.size > MOST) for (const [k, t] of words) if (now - t > WAIT) words.delete(k); words.set(n, at); return true; }
// gives the cookie to send back, or nothing when it is not the app
function prove(S, b) {
  const n = String(b && b.n || ''); if (!b || typeof b.sig !== 'string' || b.sig.length > 200) return '';
  let good = false; try { good = crypto.verify('sha256', Buffer.from(SAY + n), KEY, Buffer.from(b.sig, 'base64')); } catch {}
  if (!good || !use(n)) return '';      // the signature first, so a wrong one doesn't use the word up or fill the list
  return good ? `re_app=${pass(S)}; Path=/; Max-Age=${MONTH}; HttpOnly; SameSite=Lax` : '';
}
const NO = { error: 'This station is only for the Rabbit Ears app. Update the app to its newest version.', app: true };
module.exports = { ok, word, prove, pass, NO };
