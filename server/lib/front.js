'use strict';
// The door to the internet. A program of its own that is not allowed to read files or start programs (see lib/public.js). It speaks HTTPS,
// turns away anything that is not one of the few things a viewer asks for, and passes the rest on. It never sees the control room.
const https = require('https'), http = require('http');
const OK = /^\/(|logo\.svg|icon\.(svg|png)|brand\.png|app-qr\.svg|hls\.js|font\/(400|600|head)|api\/(guide|stations|up|away|app|prove|login|swap|logout|request|seen|unlock|lock|ready\/[a-z0-9]{1,40})|station\/[0-9a-f]{16}\.(png|jpg)|ch\/[a-z0-9]{1,40}\/(live\.m3u8|thumb\.jpg|s\d{1,20}\.ts))$/, POSTS = /^\/api\/(prove|login|swap|logout|request|seen|unlock|lock)$/;
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Robots-Tag': 'noindex, nofollow', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' };
const PASS = ['content-type', 'content-length', 'cache-control', 'set-cookie', 'content-security-policy'], agent = new http.Agent({ keepAlive: true, maxSockets: 200 });
let socketPath, server; const seen = new Map(), open = new Map();
const no = (res, code, error) => { if (res.headersSent) return res.destroy(); res.writeHead(code, { ...HEAD, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify({ error })); };
// a steady 25 a second from one place, with room for a burst
const fast = (ip) => { const t = Date.now(), s = seen.get(ip) || { n: 200, t }; s.n = Math.min(200, s.n + (t - s.t) * 0.025); s.t = t; if (seen.size > 20000) seen.clear(); seen.set(ip, s); if (s.n < 1) return true; s.n--; return false; };
function ask(req, res) {
  const from = String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''), [p, q = ''] = req.url.split('?'), post = req.method === 'POST';
  if (fast(from)) return no(res, 429, 'Slow down.'); if (req.url.length > 200 || !OK.test(p) || q && !/^[\w=&.-]*$/.test(q)) return no(res, 404, 'Not found'); if (post ? !POSTS.test(p) : POSTS.test(p) || !['GET', 'HEAD'].includes(req.method)) return no(res, 405, 'Not allowed');
  const send = (body) => {
    const headers = { 'x-from': from }; for (const k of ['cookie', 'user-agent', 'origin', 'host']) if (req.headers[k]) headers[k] = String(req.headers[k]).slice(0, 2000); if (body) { headers['content-type'] = String(req.headers['content-type'] || '').slice(0, 100); headers['content-length'] = body.length; }
    const up = http.request({ socketPath, agent, method: req.method, path: req.url, headers }, (r) => { const h = { ...HEAD }; for (const k of PASS) if (r.headers[k] !== undefined) h[k] = r.headers[k]; res.writeHead(r.statusCode, h); r.pipe(res); r.on('error', () => res.destroy()); });
    up.setTimeout(20000, () => up.destroy()); up.on('error', () => no(res, 502, 'Try again in a moment.')); res.on('close', () => { if (!res.writableEnded) up.destroy(); }); up.end(body);
  };
  if (!post) return send(); const a = []; let n = 0; req.on('data', (b) => { n += b.length; if (n > 2000) { no(res, 413, 'Too long.'); req.destroy(); } else a.push(b); }); req.on('end', () => { if (n <= 2000) send(Buffer.concat(a)); }); req.on('error', () => {});
}
process.on('message', (m) => {
  if (m.stop) return process.exit(0); const tls = { key: m.key, cert: m.cert, minVersion: 'TLSv1.2' }; if (server) return server.setSecureContext(tls);
  socketPath = m.socketPath; server = https.createServer({ ...tls, headersTimeout: 10000, requestTimeout: 20000, keepAliveTimeout: 20000, handshakeTimeout: 10000, maxHeaderSize: 8192 }, ask); server.maxConnections = 400;
  server.on('connection', (s) => { const ip = s.remoteAddress || '', n = (open.get(ip) || 0) + 1; if (n > 60) return s.destroy(); open.set(ip, n); s.on('close', () => { const k = open.get(ip) - 1; if (k > 0) open.set(ip, k); else open.delete(ip); }); s.on('error', () => {}); });
  server.on('tlsClientError', (e, s) => s.destroy()); server.on('clientError', (e, s) => s.destroy()); server.on('error', (e) => { process.send({ error: e.code }); process.exit(1); }); server.listen(m.port, () => process.send({ ready: true }));
});
process.on('disconnect', () => process.exit(0));
