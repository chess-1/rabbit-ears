'use strict';
// Watching from outside. The door (lib/front.js) runs as its own boxed-in program. It can only talk to this file, over a private pipe on this Mac,
// and this file only ever answers with public channels, to a device whose account is good right now.
const { fork, spawn, execFile } = require('child_process'), http = require('http'), https = require('https'), fs = require('fs'), path = require('path'), crypto = require('crypto'), net = require('net'), dns = require('dns').promises;
const { No } = require('./accounts'), { FFMPEG } = require('./decoder'), { chip } = require('./mixer'), askpage = require('./askpage'), app = require('./apponly'), wait = (ms) => new Promise((r) => setTimeout(r, ms)), OPENSSL = fs.existsSync('/usr/bin/openssl') ? '/usr/bin/openssl' : 'openssl';
const cookie = (req, name) => { for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === name) return p.slice(i + 1).trim(); } return ''; };
const PASS = '__Host-re', keepPass = (v, age) => `${PASS}=${v}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;
const device = (ua) => { ua = String(ua || ''); const m = /^RabbitEars\/[\d.]+ \(([\w ]{2,20})\)/.exec(ua); if (m) return `Rabbit Ears on ${m[1]}`; const on = /iPhone/.test(ua) ? 'an iPhone' : /iPad/.test(ua) ? 'an iPad' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'a Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'a Chromebook' : /Linux/.test(ua) ? 'Linux' : ''; const by = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : ''; return by && on ? `${by} on ${on}` : by || (on ? on[0].toUpperCase() + on.slice(1) : 'A device'); };

// The short code people compare: twelve letters and numbers out of the key, without the ones that look alike
const short = (pin) => { const v = pin.readBigUInt64BE(0), a = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; let t = ''; for (let i = 0; i < 12; i++) t += (i && i % 4 === 0 ? '-' : '') + a[Number(v >> BigInt(59 - 5 * i) & 31n)]; return t; };
// A smaller copy of a channel's stream, made only while someone outside watches it
// From outside the way here can falter, so nobody starts right at the edge: they get this many seconds to have in hand, and stay that far behind
const AHEAD = 7;
const SIZES = { small: ['scale=-2:480', '1000k', '96k'], normal: ['scale=-2:720', '2200k', '128k'] };
class Smaller {
  constructor(ch, dir, size) { Object.assign(this, { ch, dir, size, at: Date.now() }); fs.mkdirSync(dir, { recursive: true }); this.timer = setInterval(() => { if (Date.now() - this.at > 25000) return this.stop(); if (!this.p) return;
    const old = (d) => { try { return Date.now() - fs.statSync(path.join(d, 'live.m3u8')).mtimeMs; } catch { return Infinity; } }; if (Date.now() - this.born > 15000 && old(this.ch.dir) < 5000 && old(this.dir) > 12000) { if (this.by === 'h264_videotoolbox') chip.hung(); console.error(`${new Date().toLocaleString('en-US')}  The smaller stream hung, starting it again.`); this.stop(); this.want(); } }, 5000); }
  async want() {
    this.at = Date.now(); if (this.p || this.starting) return; this.starting = true;
    try { const from = path.join(this.ch.dir, 'live.m3u8'); for (let i = 0; i < 200; i++) { this.ch.touch(); try { if (fs.readFileSync(from, 'utf8').split('#EXTINF').length > 2) break; } catch {} await wait(40); } if (this.closed) return; this.clear();
      const [vf, v, a] = SIZES[this.size], by = this.by = chip.pick(this.ch.encoder), enc = by === 'h264_videotoolbox' ? ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-allow_sw', '1', '-profile:v', 'high'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency'];
      const p = this.p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-live_start_index', '-9', '-i', from, '-vf', vf, ...enc, '-b:v', v, '-maxrate', v, '-bufsize', v, '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-bf', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', a, '-f', 'hls', '-hls_time', '1', '-hls_list_size', '20', '-hls_delete_threshold', '10', '-hls_start_number_source', 'epoch', '-hls_flags', 'delete_segments+independent_segments+omit_endlist+temp_file', '-hls_segment_filename', path.join(this.dir, 's%d.ts'), path.join(this.dir, 'live.m3u8')], { stdio: ['ignore', 'ignore', 'pipe'] });
      this.born = Date.now(); let err = ''; p.stderr.on('data', (b) => { err = (err + b).slice(-400); }); p.on('error', () => {}); p.on('close', (c) => { if (this.p === p) { this.p = null; if (c && !this.closed) console.error('The smaller stream stopped. ' + err.trim()); } });
    } finally { this.starting = false; }
  }
  clear() { try { for (const f of fs.readdirSync(this.dir)) fs.rmSync(path.join(this.dir, f), { force: true }); } catch {} }
  stop() { const p = this.p; this.p = null; if (p) { p.kill('SIGKILL'); this.clear(); } }
  close() { this.closed = true; clearInterval(this.timer); this.stop(); fs.rmSync(this.dir, { recursive: true, force: true }); }
}

class Public {
  // o: cfg (settings), accounts, tmp, dataDir, list() public channels, get(id), send, file, art, font, viewerPage, unlock
  constructor(o) { Object.assign(this, o); this.dir = path.join(this.dataDir, 'public'); this.small = new Map(); this.word = crypto.randomBytes(12).toString('hex'); this.state_ = 'off'; this.error = ''; this.ip = ''; this.reach = 'unknown'; this.runs = 0; }
  // ---- what the door may ask for
  async answer(req, res) {
    const { send, accounts } = this, p = req.url.split('?')[0], from = String(req.headers['x-from'] || ''), post = req.method === 'POST'; let m;
    if (p === '/api/up') return send(res, 200, { up: this.word, ask: this.cfg.ask !== false }); if (p === '/brand.png') return this.brand(res, req); if (this.isArt(p)) return this.art(res, p); if (p.startsWith('/font/')) return this.font(res, p.slice(6));
    if (post) { const o = req.headers.origin; if (o && o !== 'https://' + req.headers.host || !/^application\/json\b/.test(req.headers['content-type'] || '')) return send(res, 403, { error: 'Not allowed' }); }       // another website can't press these
    const body = async () => { const a = []; for await (const b of req) a.push(b); let j; try { j = JSON.parse(Buffer.concat(a)); } catch {} return j && typeof j === 'object' ? j : {}; };
    const enter = (r) => { if (r.token) res.setHeader('Set-Cookie', keepPass(r.token, 60 * 86400)); const { code, token, ...more } = r; return send(res, code, more); };
    if (p === '/api/app') return send(res, 200, { n: app.word() }); if (p === '/api/prove') { const c = app.prove(this.S, await body()); if (!c) return send(res, 403, app.NO); res.setHeader('Set-Cookie', c); return send(res, 200, { ok: true }); }
    // Only the apps may watch. Everything is shut to a browser except what is on this list, so something added later is shut too
    const asks = this.cfg.web === 'ask', only = this.cfg.web !== 'watch' && !app.ok(this.S, req);
    if (only) {
      if (p === '/') return asks ? this.askPage(res) : this.page(res, 'app-only.html'); if (p === '/app-qr.svg') return asks && this.cfg.app ? send(res, 200, askpage.qr(this.cfg.app), 'image/svg+xml') : send(res, 404, { error: 'Not found' });
      if (!['/api/login', '/api/swap', '/api/logout', '/api/request', '/api/away'].includes(p)) return send(res, 403, app.NO);
      if (asks && ['/api/login', '/api/swap'].includes(p) && !/^RabbitEars\//.test(req.headers['user-agent'] || '')) return send(res, 403, app.NO);       // a browser has nothing to sign in to
    }
    if (p === '/api/login') { const b = await body(); return enter(await accounts.login({ user: String(b.user ?? ''), word: String(b.word ?? ''), from, device: device(req.headers['user-agent']) })); }
    if (p === '/api/swap') { const b = await body(); return enter(accounts.swap({ ticket: b.ticket, id: b.id, from })); }
    if (p === '/api/request') { if (this.cfg.ask === false) return send(res, 403, { error: 'Requests are turned off.' }); const b = await body(); try { await accounts.request({ ...b, from }); } catch (e) { if (!(e instanceof No)) throw e; return send(res, e.code === 429 ? 429 : 400, { error: e.message }); } return send(res, 200, { ok: true }); }
    const pass = cookie(req, PASS), me = accounts.check(pass), may = (id) => accounts.may(me.a, id); if (p === '/') return this.page(res, me ? 'watch.html' : 'login.html');
    if (!me) return send(res, 401, { error: 'Sign in first.', login: true }); if (p === '/api/logout') { accounts.leave(pass); res.setHeader('Set-Cookie', keepPass('', 0)); return send(res, 200, { ok: true }); }
    if (only && p !== '/api/away') return send(res, 403, app.NO);
    if (!post && this.stations.route(send, res, p)) return;
    if (p === '/api/away') return send(res, 200, { ...this.away(), home: this.home() }); if (p === '/hls.js') return this.hls(res); if (p === '/api/guide') return send(res, 200, { ...this.guide(req, may), notice: this.notice(me.d), me: { name: me.a.name, until: me.a.until || undefined } });
    if (p === '/api/seen') { const b = await body(); if (/^[a-z0-9]{1,20}$/.test(b.id || '')) { me.d.notice = b.id; accounts.dirty = 1; } return send(res, 200, { ok: true }); }
    if (p === '/api/unlock' || p === '/api/lock') return this.unlock(req, res, p === '/api/lock', `out ${me.a.id}`, may);
    if ((m = /^\/api\/ready\/([a-z0-9]+)$/.exec(p))) { const c = may(m[1]) && this.get(m[1]); if (c && this.may(c, req)) { c.touch(); this.stream(c); } return send(res, 200, { ok: true }); }
    if ((m = /^\/ch\/([a-z0-9]+)\/(live\.m3u8|thumb\.jpg|s\d+\.ts)$/.exec(p))) {
      const c = may(m[1]) && this.get(m[1]); if (!c) return send(res, 404, { error: 'Not found' }); if (!this.may(c, req)) return send(res, 403, { error: 'This channel is locked.' });
      if (m[2] === 'thumb.jpg') { const b = await c.thumb().catch(() => null); if (!b) return send(res, 404, { error: 'Not found' }); res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=10' }); return res.end(b); }
      me.d.ch = c.id; me.d.at = Date.now(); c.viewers.set('out ' + me.d.id, Date.now()); this.seen(m[1], 'out ' + me.d.id, 'account ' + me.a.id, false); c.touch(); const dir = this.stream(c);
      if (m[2] !== 'live.m3u8') fs.stat(path.join(dir, m[2]), (e, s) => { if (s) this.sent = (this.sent || 0) + s.size; });
      if (m[2] !== 'live.m3u8') return this.file(res, path.join(dir, m[2]), 'video/mp2t', 'private, max-age=60');
      const f = path.join(dir, 'live.m3u8'); let gone = false; res.on('close', () => { gone = true; }); let t = ''; for (const from = Date.now(); !gone && Date.now() - from < 12000;) { try { t = fs.readFileSync(f, 'utf8'); } catch { t = ''; } const n = t.split('#EXTINF').length - 1; if (n >= 4 || n > 1 && Date.now() - from > 5000) break; c.touch(); await wait(40); }
      if (gone) return; if (!t) return send(res, 503, { error: 'Not ready yet' }); res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }); return res.end(t.replace('#EXT-X-MEDIA-SEQUENCE', `#EXT-X-START:TIME-OFFSET=-${AHEAD}\n#EXT-X-MEDIA-SEQUENCE`));
    }
    send(res, 404, { error: 'Not found' });
  }
  stream(c) { const q = this.cfg.quality; if (q === 'best') return c.dir; let s = this.small.get(c.id); if (s && (s.size !== q || s.ch !== c)) { s.close(); s = null; } if (!s) this.small.set(c.id, s = new Smaller(c, path.join(this.tmp, `out-${c.id}-${q}`), q)); s.want(); return s.dir; }
  // the page for asking for an account. With `show` it is the same page, for a look at it in the control room
  askPage(res, show, home) { const { html, rules } = askpage.page(this.pub('request.html'), { name: this.S.name, brand: this.S.brand, ask: (home ? this.S.askHome : this.cfg.ask) !== false, app: this.cfg.app, lock: home ? this.pub('nacl.js') : '' }); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': rules }); res.end(show ? html.replace('<button id="go">Send request', '<button id="go" disabled>Send request') : html); }
  // the page, allowed to run its own script and nothing else
  page(res, name) { let t; try { t = fs.readFileSync(this.pub(name), 'utf8'); } catch { return this.send(res, 404, { error: 'Not found' }); } const own = [...t.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => `'sha256-${crypto.createHash('sha256').update(x[1]).digest('base64')}'`).join(' '); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': `default-src 'none'; script-src 'self' ${own}; object-src 'none'; worker-src 'self' blob:; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` }); res.end(t); }

  // ---- opening and closing it
  async start() {
    this.stop(); const run = ++this.runs; this.state_ = 'opening'; this.error = '';
    try {
      const sock = path.join(this.tmp, 'door'); fs.rmSync(sock, { force: true }); const s = this.server = http.createServer((req, res) => this.answer(req, res).catch((e) => { if (e.code !== 429) console.error('Outside: ' + e.message); if (!res.headersSent) this.send(res, e.code === 429 ? 429 : 500, { error: e.code === 429 ? e.message : 'Try again.' }); }));
      await new Promise((ok, no) => { s.once('error', no); s.listen(sock, ok); }); fs.chmodSync(sock, 0o600); await this.findIp(); const c = await this.certificate(); if (run !== this.runs) return;
      const f = path.join(__dirname, 'front.js'), p = this.door = fork(f, [], { execArgv: ['--permission', `--allow-fs-read=${fs.realpathSync(f)}`], env: {}, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] }); let err = ''; p.stderr.on('data', (b) => { err = (err + b).slice(-500); });
      p.on('message', (m) => { if (this.door !== p) return; if (m.ready) { this.state_ = 'on'; this.look(); } else if (m.error) { this.stuck = true; this.state_ = 'error'; this.error = m.error === 'EADDRINUSE' ? `Something else on this Mac is using ${this.cfg.port}. Pick another number.` : 'It could not be opened.'; } });
      p.on('close', () => { if (this.door !== p) return; this.door = null; if (this.stuck) { this.stuck = false; return; } console.error('The outside door closed, opening it again. ' + err.trim()); this.state_ = 'opening'; setTimeout(() => { if (run === this.runs && this.cfg.on) this.start(); }, 3000); });
      p.send({ key: c.key, cert: c.cert, port: this.cfg.port, socketPath: sock }); clearInterval(this.every); this.every = setInterval(() => this.mind(), 600000); this.every.unref();
    } catch (e) { if (run !== this.runs) return; console.error(e); this.state_ = 'error'; this.error = 'Public access could not be opened.'; }
  }
  stop() { this.runs++; this.state_ = 'off'; this.reach = 'unknown'; clearInterval(this.every); const p = this.door; this.door = null; if (p) p.kill('SIGKILL'); if (this.server) { this.server.close(); this.server.closeAllConnections(); } this.server = null; for (const s of this.small.values()) s.close(); this.small.clear(); }
  async mind() { const was = this.ip; await this.findIp(); const c = await this.certificate().catch(() => null); if (c && c.fresh && this.door) this.door.send({ key: c.key, cert: c.cert }); if (this.ip !== was) console.log('The home address changed.'); this.look(); }
  async findIp() { await this.askIp(); const n = this.cfg.how === 'name' && this.cfg.name; if (!n || !this.ip || process.env.PUBLIC_IP !== undefined) { this.nameAt = 0; return; } try { const r = new dns.Resolver({ timeout: 4000, tries: 1 }); r.setServers(['1.1.1.1', '8.8.8.8']); const l = this.ip.includes(':') ? await r.resolve6(n) : await r.resolve4(n); this.nameFor = n; this.nameOk = l.includes(this.ip); this.nameAt = Date.now(); } catch { this.nameAt = 0; } }      // a public name server: the one at home may answer with a home address
  async askIp() { if (process.env.PUBLIC_IP !== undefined) { this.ip = process.env.PUBLIC_IP; this.ipAt = Date.now(); return; } for (const u of ['https://api.ipify.org', 'https://checkip.amazonaws.com']) { try { const t = (await (await fetch(u, { signal: AbortSignal.timeout(5000), redirect: 'error' })).text()).trim(); if (net.isIP(t)) { this.ip = t; this.ipAt = Date.now(); return; } } catch {} } }
  // For Home: with outside viewing off nothing keeps the address up to date, so it is looked up when Home is open, at most every ten minutes
  known() { if (Date.now() - Math.max(this.ipAt || 0, this.asked || 0) > 600000) { this.asked = Date.now(); this.findIp().catch(() => {}); } return this.ip; }
  get host() { return this.cfg.how === 'name' ? this.cfg.name : this.ip; }
  get url() { const h = this.host; return h ? `https://${h.includes(':') ? `[${h}]` : h}${this.cfg.port === 443 ? '' : ':' + this.cfg.port}` : ''; }
  // Knock from in here. Many home routers don't let you reach your own address from inside, so no answer doesn't mean it is closed
  look() { const url = this.url; if (!url || this.state_ !== 'on') return; const key = this.word; const r = https.get(url + '/api/up', { rejectUnauthorized: false, timeout: 5000 }, (a) => { let t = ''; a.on('data', (b) => { if (t.length < 500) t += b; }); a.on('end', () => { if (url !== this.url) return; let j = {}; try { j = JSON.parse(t); } catch {} this.reach = j.up === key ? 'yes' : 'other'; }); }); r.on('timeout', () => r.destroy()); r.on('error', () => { if (url === this.url) this.reach = 'unknown'; }); }
  // A certificate made on this Mac. The traffic is scrambled, but browsers warn, since nobody they know has vouched for it
  async certificate() {
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); const f = (n) => path.join(this.dir, n), names = [this.cfg.how === 'name' && this.cfg.name, this.ip, 'localhost', '127.0.0.1'].filter(Boolean), read = () => ({ key: fs.readFileSync(f('key.pem'), 'utf8'), cert: fs.readFileSync(f('cert.pem'), 'utf8') });
    try { const c = read(), x = new crypto.X509Certificate(c.cert); if (Date.parse(x.validTo) - Date.now() > 30 * 864e5 && names.every((n) => net.isIP(n) ? x.checkIP(n) : x.checkHost(n))) return c; } catch {}
    // the key stays the same when the address changes: the apps know this server by it
    try { if (crypto.createPrivateKey(fs.readFileSync(f('key.pem'))).asymmetricKeyDetails.namedCurve !== 'prime256v1') throw 0; } catch { const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }); fs.writeFileSync(f('key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 }); } let d = 0, i = 0;
    fs.writeFileSync(f('make.cnf'), `[req]\ndistinguished_name=n\nx509_extensions=v\nprompt=no\n[n]\nCN=Rabbit Ears\n[v]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=${names.map((n) => net.isIP(n) ? `IP.${++i}:${n}` : `DNS.${++d}:${n}`).map((x) => x.replace(/^(IP|DNS)\.\d+:/, '$1:')).join(',')}\n`);
    await new Promise((ok, no) => execFile(OPENSSL, ['req', '-new', '-x509', '-key', f('key.pem'), '-config', f('make.cnf'), '-days', '397', '-sha256', '-out', f('cert.pem')], (e, a, b) => e ? no(new Error('No certificate. ' + b)) : ok())); return { ...read(), fresh: true };
  }
  // ---- for the apps: where to find this server from outside, and proof that it is this one
  get identity() {
    try { const pem = fs.readFileSync(path.join(this.dir, 'key.pem'), 'utf8'); if (this.pem !== pem) { const key = crypto.createPrivateKey(pem), j = crypto.createPublicKey(key).export({ format: 'jwk' }), raw = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]), pin = crypto.createHash('sha256').update(raw).digest(); this.pem = pem; this.me = { key, raw: raw.toString('base64'), pin: pin.toString('hex'), code: short(pin) }; } return this.me; } catch { return null; }
  }
  // Every address that leads here, the one picked in settings first
  get hosts() { const { how, name } = this.cfg; return [...new Set(how === 'name' ? [name, this.ip] : [this.ip, name])].filter(Boolean); }
  away(nonce) { const on = !!this.cfg.on && this.state_ === 'on', me = this.identity, o = { on, port: this.cfg.port, hosts: on ? this.hosts : [] }; if (me && /^[0-9a-f]{32,64}$/.test(nonce || '')) { o.key = me.raw; o.sig = crypto.sign('sha256', Buffer.from('Rabbit Ears, this is home: ' + nonce), me.key).toString('base64'); } return o; }
  state() { const { on, port, how, name, quality } = this.cfg; return { on, port, how, name, quality, web: this.cfg.web, app: this.cfg.app, state: this.state_, error: this.error, url: on ? this.url : '', ip: this.ip, reach: this.reach, at: this.ipAt || 0, code: on && this.identity ? this.identity.code : '' }; }
}
module.exports = { device, Public };
