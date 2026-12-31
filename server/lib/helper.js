'use strict';
// A website's own rabbit-ears.js, which lets the site save things on this Mac. It runs in a program of its own,
// so whatever goes wrong in it, a crash or a loop that never ends, the server and the channels carry on.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const NAME = 'rabbit-ears.js', PASS = 'x-rabbit-ears-pass', FROM = 'x-rabbit-ears-from', QUIET = +process.env.HELPER_QUIET || 30000;
const stamp = (dir) => { try { const s = fs.statSync(path.join(dir, NAME)); return s.isFile() ? s.mtimeMs + ':' + s.size + ':' + s.ino : ''; } catch { return ''; } };
const hasHelper = (dir) => !!dir && !!stamp(dir);

class Helper {
  constructor(dir, onSaves) { this.dir = dir; this.onSaves = onSaves; this.error = ''; this.now = null; }
  // The running copy. It is started again when the file has changed, or after it stopped by itself.
  get() {
    const key = stamp(this.dir), n = this.now; if (n && n.key === key && (!n.over || n.broken || Date.now() - n.at < 1000)) return n.ready;
    if (n) this.let(n); const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 're-')), me = this.now = { key, at: Date.now(), sock: path.join(tmp, 's') };
    const p = me.p = spawn(process.execPath, [__filename, path.join(this.dir, NAME), me.sock], { cwd: this.dir, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    const problem = (t) => { if (this.now === me && t) { this.error = String(t).slice(0, 200); console.error(`The website's ${NAME} had a problem: ${this.error}`); } };
    me.ready = new Promise((ok) => {
      p.on('message', (m) => { if (m.saves) { if (this.now === me && this.onSaves) this.onSaves(m.saves); } else if (m.ok) { if (this.now === me) this.error = ''; ok(me); } else { me.broken = !!m.load; problem(m.error); } });
      p.on('error', (e) => { me.over = true; problem(e.message); ok(null); }); p.on('exit', () => { me.over = true; fs.rm(tmp, { recursive: true, force: true }, () => {}); ok(null); });
      setTimeout(() => { if (!me.over && !p.connected) return; ok(null); }, 10000).unref();
    });
    return me.ready;
  }
  let(n) { if (!n.over && n.p.connected) n.p.disconnect(); }          // it finishes what it is doing, then stops
  close() { if (this.now) this.let(this.now); this.now = null; }
  // Resolves once it has finished what it was doing and is gone
  stop() { const n = this.now; this.close(); return !n || n.over ? Promise.resolve() : new Promise((ok) => { n.p.once('exit', ok); setTimeout(() => { n.p.kill('SIGKILL'); }, 11000).unref(); }); }
  // Resolves to true when the file answered the request, or false when the page should be served as usual.
  async ask(req, res, extra) {
    const h = await this.get(), fail = (code, text) => { if (!res.headersSent) { res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(text); } else res.destroy(); }; if (!h) return false;
    return new Promise((ok) => {
      let timer, done = false; const end = (v) => { if (done) return; done = true; clearTimeout(timer); ok(v); };
      const headers = { ...req.headers, [FROM]: req.socket.remoteAddress || '' }; for (const k of ['connection', 'keep-alive', 'expect', 'upgrade', PASS]) delete headers[k]; headers.connection = 'keep-alive';      // or an answer given before all of a large upload is in gets cut off
      const up = http.request({ socketPath: h.sock, method: req.method, path: req.url, headers, agent: false }, (r) => {
        clearTimeout(timer); if (r.headers[PASS]) { r.resume(); req.unpipe(up); req.resume(); end(false); return void up.destroy(); }
        const out = { ...r.headers, ...extra }; for (const k of ['connection', 'keep-alive', 'transfer-encoding']) delete out[k];
        res.writeHead(r.statusCode, out); r.on('error', () => res.destroy()); r.on('aborted', () => res.destroy()); r.on('end', () => { if (!up.writableFinished) { req.unpipe(up); req.resume(); up.destroy(); } }); r.pipe(res); end(true);   // answered: let the rest of the upload go by
      });
      up.on('error', () => { if (done) return; req.unpipe(up); req.resume(); fail(502, 'The website could not save or load that. Try again.'); end(true); });
      // the whole request is in and still no answer: it is stuck
      up.on('finish', () => { if (!done) timer = setTimeout(() => { if (done) return; if (this.now === h) this.error = 'It stopped answering, so it was started again.'; h.over = true; h.p.kill('SIGKILL'); }, QUIET); });
      res.on('close', () => { if (!res.writableFinished) { up.destroy(); end(true); } }); req.pipe(up);
    });
  }
}

// ---- the other side: this file, started as a program of its own
// Which folder the site saves in. The file can say so itself, with  module.exports.storage = '/a/folder'.  If it doesn't,
// it is noticed: as it puts the name of the folder together, which is when it starts, or from the files it uses. A folder of
// its own in Application Support, or one inside the website's folder.
function notice(site, say) {
  const lib = path.join(os.homedir(), 'Library', 'Application Support') + path.sep, mine = process.env.RABBIT_EARS_HOME || ''; let told = '';
  const exists = fs.existsSync.bind(fs), full = path.resolve.bind(path), tell = (d) => { if (d !== told) { told = d; say({ saves: d }); } }, see = (p, write) => {
    if (told || typeof p !== 'string' && !(p instanceof URL)) return; try { p = full(p instanceof URL ? require('url').fileURLToPath(p) : p); } catch { return; }
    if (p.startsWith(lib)) { const d = lib + p.slice(lib.length).split(path.sep)[0]; if (d !== mine && p !== d + path.sep) tell(d); }
    else if (write && p.startsWith(site + path.sep)) { const x = p.slice(site.length + 1).split(path.sep); if (x.length > 1 || write === 'dir') tell(path.join(site, x[0])); } };
  const wrap = (o, names, how) => { for (const n of names) if (typeof o[n] === 'function') { const f = o[n]; o[n] = Object.assign(function (...a) { see(a[0], how); return f.apply(this, a); }, f); } };
  const reads = ['readFile', 'readdir', 'stat', 'access', 'open'], writes = ['writeFile', 'appendFile', 'rename', 'copyFile']; for (const o of [fs, fs.promises]) { wrap(o, reads, ''); wrap(o, writes, 'file'); wrap(o, ['mkdir'], 'dir'); }
  wrap(fs, [...reads.map((n) => n + 'Sync'), 'existsSync', 'createReadStream'], ''); wrap(fs, [...writes.map((n) => n + 'Sync'), 'createWriteStream'], 'file'); wrap(fs, ['mkdirSync'], 'dir'); 
  for (const n of ['join', 'resolve']) { const f = path[n]; path[n] = function (...a) { const r = f.apply(this, a); if (!told && r.startsWith(lib) && exists(lib + r.slice(lib.length).split(path.sep)[0])) see(r, ''); return r; }; }
  require('module').syncBuiltinESMExports(); return tell;
}
async function host(file, sock) {
  const say = (m, then) => process.connected ? process.send(m, () => then && then()) : then && then(), text = (e) => e && e.message || String(e); let loaded = false;
  const over = (e) => { say({ error: text(e), load: !loaded }, () => process.exit(1)); setTimeout(() => process.exit(1), 500); }; process.on('uncaughtException', over); process.on('unhandledRejection', over);
  const tell = notice(path.dirname(file), say); let f = await import(require('url').pathToFileURL(file)); for (let i = 0; i < 2 && typeof f !== 'function'; i++) f = f && f.default; if (typeof f !== 'function') throw new Error('It has to export a function.'); if (typeof f.storage === 'string' && path.isAbsolute(f.storage)) tell(path.resolve(f.storage));
  const server = http.createServer(async (req, res) => {
    const from = req.headers[FROM]; delete req.headers[FROM]; const i = req.rawHeaders.findIndex((x, k) => !(k & 1) && x.toLowerCase() === FROM); if (i >= 0) req.rawHeaders.splice(i, 2); Object.defineProperty(req.socket, 'remoteAddress', { value: from, configurable: true });
    try { if (await f(req, res) === true || res.headersSent) return; for (const n of res.getHeaderNames()) res.removeHeader(n); res.writeHead(204, { [PASS]: '1' }); res.end(); }
    catch (e) { say({ error: text(e) }); if (res.headersSent) return res.destroy(); for (const n of res.getHeaderNames()) res.removeHeader(n); res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('The website could not save or load that.'); }
  });
  server.requestTimeout = 0; process.on('disconnect', () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 10000); });
  server.listen(sock, () => { loaded = true; say({ ok: true }); });
}
if (require.main === module) { process.on('SIGINT', () => {}); host(process.argv[2], process.argv[3]).catch((e) => { process.send && process.connected ? process.send({ error: e && e.message || String(e), load: true }, () => process.exit(1)) : process.exit(1); }); }
module.exports = { Helper, hasHelper, NAME };
