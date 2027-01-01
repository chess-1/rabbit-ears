'use strict';
// Only the Rabbit Ears apps may watch, when that is turned on. An app proves what it is: the server makes up a word, the app signs it with a key
// that only the apps carry, and gets a pass for a month. A browser has no such key. The half that is here can check a signature, not make one.
const crypto = require('crypto');
const KEY = crypto.createPublicKey(process.env.APP_KEY || '-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEvH68PTAKwMfca3qU8g0gnpi2FevJ\n9/dVTbGs/TMx/zPBhhteu8Y3cCsSwEfKRXPiD0cnxo5DxnrW2lq80org+w==\n-----END PUBLIC KEY-----\n');
const MONTH = 30 * 86400, WAIT = 60000, MOST = 2000, SAY = 'Rabbit Ears, this is the app: ';
const words = new Map();                                    // given out, each good once and for a minute
const cookie = (req, name) => { for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return ''; };
const mark = (S, until) => crypto.createHmac('sha256', S.secret).update('app:' + until).digest('hex');
const pass = (S) => { const until = Math.floor(Date.now() / 1000) + MONTH; return `${until}.${mark(S, until)}`; };
function ok(S, req) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(cookie(req, 're_app')); if (!m || +m[1] * 1000 < Date.now()) return false;
  return crypto.timingSafeEqual(Buffer.from(m[2]), Buffer.from(mark(S, +m[1])));
}
function word() { const t = Date.now(); for (const [k, at] of words) { if (t - at < WAIT && words.size < MOST) break; words.delete(k); } const n = crypto.randomBytes(24).toString('hex'); words.set(n, t); return n; }
// gives the cookie to send back, or nothing when it is not the app
function prove(S, b) {
  const n = String(b && b.n || ''), at = words.get(n); words.delete(n); if (!at || Date.now() - at > WAIT || typeof b.sig !== 'string' || b.sig.length > 200) return '';
  let good = false; try { good = crypto.verify('sha256', Buffer.from(SAY + n), KEY, Buffer.from(b.sig, 'base64')); } catch {}
  return good ? `re_app=${pass(S)}; Path=/; Max-Age=${MONTH}; HttpOnly; SameSite=Lax` : '';
}
const NO = { error: 'This station is only for the Rabbit Ears app. Update the app to its newest version.', app: true };
module.exports = { ok, word, prove, pass, NO };
