'use strict';
// The web page people get when the web is only for asking for an account, at home or from outside. There is no player in it and nothing to sign in to. Its own
// small script is the only one allowed to run, it may talk to this server and nowhere else, and no video or sound can load in it at all.
const fs = require('fs'), crypto = require('crypto'), qrcode = require('./qr');
const safe = (t) => String(t).replace(/[&<>"'{}]/g, (c) => `&#${c.charCodeAt(0)};`);
// Only Apple's own addresses, so the page can't be made to send people anywhere else
function link(v) { v = String(v || '').trim(); if (!v) return ''; let u; try { u = new URL(/^https?:/i.test(v) ? v : 'https://' + v); } catch { return null; } return u.protocol === 'https:' && ['testflight.apple.com', 'apps.apple.com'].includes(u.hostname) && !u.username && !u.password && !u.port && u.pathname.length > 1 && u.href.length < 250 ? u.href : null; }
let had = '', pic = '';
function qr(v) {
  if (v === had) return pic; const q = qrcode(0, 'M'); q.addData(v); q.make(); const n = q.getModuleCount(); let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) { let w = 1; while (x + w < n && q.isDark(y, x + w)) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w - 1; }
  had = v; return pic = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${d}"/></svg>`;
}
function page(file, { name, brand, ask, app, lock }) {
  let t = fs.readFileSync(file, 'utf8'); const drop = (k) => { t = t.replace(new RegExp(`<!--${k}-->[\\s\\S]*?<!--/${k}-->`, 'g'), ''); }; if (!ask) drop('ask'); if (!app) drop('link'); if (!ask || !lock) drop('lock');
  const v = { name: safe(name || 'Rabbit Ears'), logo: brand ? '/brand.png?h=264' : '/logo.svg', kind: brand ? 'own' : 're', by: brand ? '' : ' hidden', st: brand || !name ? ' hidden' : '', link: safe(app), lock: lock ? fs.readFileSync(lock, 'utf8') : '' }; t = t.replace(/\{\{(\w+)\}\}/g, (m, k) => v[k] ?? '');
  const own = [...t.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => `'sha256-${crypto.createHash('sha256').update(x[1]).digest('base64')}'`).join(' ') || "'none'";
  return { html: t, rules: `default-src 'none'; script-src ${own}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'; media-src 'none'; worker-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'` };
}
module.exports = { link, qr, page };
