'use strict';
// At home a page is not encrypted, so a password is scrambled before it is sent. The server gives out a lock that works once, and only the server
// can open what is put behind it: someone listening in learns nothing, and can't send the same thing again. The web page and the apps each use what they have.
const crypto = require('crypto'), nacl = require('../public/nacl.js'), WAIT = 600000, MOST = 300;
const out = new Map();                                     // given out and not used yet
function give() {
  const now = Date.now(); for (const [k, l] of out) { if (now - l.at < WAIT && out.size < MOST) break; out.delete(k); }
  const n = crypto.randomBytes(18).toString('hex'), e = crypto.createECDH('prime256v1'), box = nacl.box.keyPair(); e.generateKeys(); out.set(n, { e, box, at: now });
  return { n, key: e.getPublicKey('base64'), box: Buffer.from(box.publicKey).toString('base64') };
}
// What was inside, or nothing when it is not for a lock we gave out
function open(b) {
  const l = b && out.get(String(b.n)); if (!l) return null; out.delete(String(b.n)); if (Date.now() - l.at > WAIT || typeof b.sealed !== 'string' || b.sealed.length > 4000) return null;
  try {
    const raw = Buffer.from(b.sealed, 'base64'); let t;
    if (b.nonce) { const r = nacl.box.open(new Uint8Array(raw), new Uint8Array(Buffer.from(String(b.nonce), 'base64')), new Uint8Array(Buffer.from(String(b.pub), 'base64')), l.box.secretKey); if (!r) return null; t = Buffer.from(r); }
    else { const key = Buffer.from(crypto.hkdfSync('sha256', l.e.computeSecret(Buffer.from(String(b.pub), 'base64')), Buffer.from(String(b.n)), Buffer.from('Rabbit Ears sign-in'), 32)), d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12)); d.setAuthTag(raw.subarray(-16)); t = Buffer.concat([d.update(raw.subarray(12, -16)), d.final()]); }
    const j = JSON.parse(t.toString('utf8')); return j && typeof j === 'object' ? j : null;
  } catch { return null; }
}
module.exports = { give, open };
