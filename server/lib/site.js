'use strict';
// Your own website, served from one folder on its own port. Reading only: nothing outside that folder and no hidden files.
// With Local site storage on, the site's own rabbit-ears.js gets every request first, so the site can save things. See helper.js.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), { Helper, hasHelper, NAME } = require('./helper'), { near, known } = require('./near');
const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8', xml: 'application/xml', webmanifest: 'application/manifest+json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', wasm: 'application/wasm' };
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const hasIndex = (dir) => { try { return fs.statSync(path.join(dir, 'index.html')).isFile(); } catch { return false; } };
// A whole home folder or disk would share far more than a website.
const tooWide = (dir) => { const d = real(dir), home = real(os.homedir()); return !d || d === '/' || d === home || home.startsWith(d + '/') || d === path.join(home, 'Library') || d.startsWith(path.join(home, 'Library') + '/'); };

// The file a web address means, or null. `redirect` when a folder is missing its last slash.
function find(dir, url) {
  let p; try { p = decodeURIComponent(url.split(/[?#]/)[0]); } catch { return null; }
  if (!p.startsWith('/') || /[\0\\]/.test(p) || p.split('/').some((x) => x.startsWith('.'))) return null;
  const root = real(dir); if (!root) return null; let f = real(path.join(root, p)); const inside = (x) => x && (x === root || x.startsWith(root + path.sep)) && !path.relative(root, x).split(path.sep).some((n) => n.startsWith('.'));
  if (!inside(f) || path.relative(root, f).toLowerCase() === NAME) return null;      // the site's own code is not a page
  if (fs.statSync(f).isDirectory()) { if (!p.endsWith('/')) return { redirect: true }; f = real(path.join(f, 'index.html')); if (!inside(f)) return null; }
  const st = fs.statSync(f); return st.isFile() ? { file: f, size: st.size, time: st.mtime } : null;
}
class Site {
  constructor(run, onSaves, names = () => []) { this.names = names; this.run = run; this.onSaves = onSaves; this.hold = null; this.server = null; this.port = 0; this.dir = ''; this.helper = null; }
  // Local site storage. The file is never opened while this is off.
  store(on) { if (this.helper && (!on || this.helper.dir !== this.dir)) { this.helper.close(); this.helper = null; } if (on && !this.helper) { this.helper = new Helper(this.dir, this.onSaves); if (hasHelper(this.dir)) this.helper.get().catch(() => {}); } }
  // Does something while the site's own file is not running. Anyone using the website waits a moment
  async quiet(work) { while (this.hold) await this.hold; let go; this.hold = new Promise((ok) => { go = ok; }); try { if (this.helper) await this.helper.stop(); return await work(); } finally { this.hold = null; go(); } }
  async handle(req, res) {
    while (this.hold) await this.hold;
    const h = this.helper; if (h && hasHelper(h.dir)) { let took = false; try { took = await h.ask(req, res, { 'X-Rabbit-Ears-Run': this.run }); } catch (e) { console.error(e); } if (took || res.headersSent || res.destroyed) return; }
    this.page(req, res);
  }
  page(req, res) {
    const say = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Rabbit-Ears-Run': this.run }); res.end(text); };
    if (req.method !== 'GET' && req.method !== 'HEAD') return say(405, 'Reading only');
    let f; try { f = find(this.dir, req.url); } catch { f = null; } if (!f) return say(404, 'Page not found');
    if (f.redirect) { const [p, q] = req.url.split('?'); res.writeHead(302, { Location: './' + p.split('/').pop() + '/' + (q ? '?' + q : '') }); return res.end(); }
    const h = { 'Content-Type': TYPES[path.extname(f.file).slice(1).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Last-Modified': f.time.toUTCString(), 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'X-Rabbit-Ears-Run': this.run };
    const since = Date.parse(req.headers['if-modified-since']); if (!req.headers.range && since >= Math.floor(f.time / 1000) * 1000) { res.writeHead(304, h); return res.end(); }
    // videos on a page ask for one piece at a time
    let a = 0, z = f.size - 1, code = 200; const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (m && (m[1] || m[2])) { if (m[1]) { a = +m[1]; if (m[2]) z = Math.min(z, +m[2]); } else a = Math.max(0, f.size - +m[2]); if (a > z) { res.writeHead(416, { 'Content-Range': `bytes */${f.size}` }); return res.end(); } code = 206; h['Content-Range'] = `bytes ${a}-${z}/${f.size}`; }
    h['Content-Length'] = Math.max(0, z - a + 1); res.writeHead(code, h); if (req.method === 'HEAD' || !f.size) return res.end();
    const r = fs.createReadStream(f.file, { start: a, end: z }); r.on('error', () => res.destroy()); res.on('close', () => r.destroy()); r.pipe(res);
  }
  // Opens on a port. The old one keeps going unless the new one works.
  async open(port) { const s = http.createServer((q, r) => { if (!known(q.headers.host, this.names())) { r.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Rabbit-Ears-Run': this.run }); return r.end('This server does not know that name. Use the address shown in Rabbit Ears.'); } this.handle(q, r); }); s.on('connection', (k) => { if (!near(k.remoteAddress)) k.destroy(); }); await new Promise((ok, no) => { s.once('error', no); s.listen(port, ok); }); s.removeAllListeners('error'); s.on('error', () => {}); this.close(); this.server = s; this.port = port; if (this.helper && hasHelper(this.dir)) this.helper.get().catch(() => {}); }
  close() { if (this.helper) this.helper.close(); if (this.server) { this.server.close(); this.server.closeAllConnections(); this.server = null; this.port = 0; } }
}
module.exports = { Site, hasIndex, hasHelper, tooWide };
