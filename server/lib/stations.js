'use strict';
// The public stations: a list on GitHub that people add their own to. This Mac reads it for everyone watching, so nobody's phone or browser has to ask GitHub.
// What comes back is someone else's words: it is checked here, and the page only ever shows it as text.
const BASE = process.env.STATIONS_BASE || 'https://raw.githubusercontent.com/chess-1/rabbit-ears-stations/main/', FRESH = 300000, AGAIN = 30000, MOST = 500, PIC = 2e6;
function rows(text) { const all = []; let row = [], c = '', q = false; text = text.replace(/^\ufeff/, ''); for (let i = 0; i < text.length; i++) { const x = text[i]; if (q) { if (x !== '"') c += x; else if (text[i + 1] === '"') { c += '"'; i++; } else q = false; } else if (x === '"') q = true; else if (x === ',') { row.push(c); c = ''; } else if (x === '\n') { row.push(c.replace(/\r$/, '')); all.push(row); row = []; c = ''; } else c += x; } if (c || row.length) { row.push(c); all.push(row); } const [h = [], ...r] = all; return r.map((x) => Object.fromEntries(h.map((k, i) => [k.trim(), x[i] || '']))); }
const tidy = (s, max) => String(s || '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// a web name or a number, and maybe a port: nothing that could turn into another kind of link
const place = (s) => { const m = /^([a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?)(?::(\d{1,5}))?$/i.exec(s); return m && (!m[2] || +m[2] > 0 && +m[2] < 65536) ? s.toLowerCase() : ''; };
function parse(text) {
  const out = [], seen = new Set();
  for (const r of rows(text)) { const name = tidy(r.name, 40), address = place(tidy(r.address, 300)); if (!name || !address || seen.has(address)) continue; seen.add(address); const logo = (/^logos\/([0-9a-f]{16}\.(?:png|jpg))$/.exec(r.logo) || [])[1], code = /^[0-9A-Z]{4}(-[0-9A-Z]{4}){2}$/.test(r.code) ? r.code : undefined; out.push({ name, address, description: tidy(r.description, 200), adult: r.adult === 'yes' || undefined, logo: logo ? '/station/' + logo : undefined, code }); if (out.length >= MOST) break; }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
async function read(p, max) { const r = await fetch(BASE + p, { signal: AbortSignal.timeout(12000), redirect: 'error' }); if (!r.ok) throw new Error('GitHub said ' + r.status); const a = []; let n = 0; for await (const b of r.body) { n += b.length; if (n > max) throw new Error('Too large'); a.push(b); } return Buffer.concat(a); }
class Stations {
  constructor() { this.list = null; this.at = 0; this.tried = 0; this.pics = new Map(); }
  async load() { if (this.list && Date.now() - this.at < FRESH || this.tried && Date.now() - this.tried < AGAIN && !this.busy) return; return this.busy ||= (async () => { this.tried = Date.now(); try { this.list = parse((await read('stations.csv', 1e6)).toString('utf8')); this.at = Date.now(); this.tried = 0; } catch (e) { console.error('The list of stations: ' + e.message); } finally { this.busy = null; } })(); }
  async answer(send, res) { await this.load(); return this.list ? send(res, 200, { stations: this.list }) : send(res, 503, { error: 'The list can\'t be reached right now.' }); }
  // a logo, only when it is on the list and really is a picture
  async logo(send, res, name) {
    const no = () => send(res, 404, { error: 'Not found' }); if (!this.list) await this.load(); if (!(this.list || []).some((x) => x.logo === '/station/' + name)) return no(); let p = this.pics.get(name);
    if (!p) { p = read('logos/' + name, PIC).then((b) => { const png = b.length > 24 && b.readUInt32BE(0) === 0x89504e47, jpg = b.length > 24 && b[0] === 255 && b[1] === 216 && b[2] === 255; if (!png && !jpg) throw new Error('Not a picture'); return { b, type: png ? 'image/png' : 'image/jpeg' }; }); p.catch(() => setTimeout(() => this.pics.get(name) === p && this.pics.delete(name), AGAIN).unref()); this.pics.set(name, p); if (this.pics.size > 40) this.pics.delete(this.pics.keys().next().value); }
    let g; try { g = await p; } catch { return no(); } res.writeHead(200, { 'Content-Type': g.type, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" }); res.end(g.b);
  }
  // true when this was a question for here
  route(send, res, p) { if (p === '/api/stations') { this.answer(send, res).catch(() => { if (!res.headersSent) send(res, 500, { error: 'Try again.' }); }); return true; } const m = /^\/station\/([0-9a-f]{16}\.(?:png|jpg))$/.exec(p); if (m) { this.logo(send, res, m[1]).catch(() => { if (!res.headersSent) send(res, 404, { error: 'Not found' }); }); return true; } return false; }
}
module.exports = { Stations, parse };
