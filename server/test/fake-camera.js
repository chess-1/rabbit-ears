'use strict';
// A stand-in for a UniFi camera: RTSPS with a self-signed certificate, H.264 picture and AAC sound.
// Like UniFi, it only offers plain RTP inside the encrypted connection when enableSrtp is not asked for.
const tls = require('tls'), dgram = require('dgram'), { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
module.exports = async function fakeCamera({ key = 'testkey', color = 'blue', sound = true, tone = 880 } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cam-')), clients = new Set(); let sdp = '';
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', d + '/k.pem', '-out', d + '/c.pem', '-days', '2', '-subj', '/CN=fake'], { stdio: 'ignore' });
  const socks = [0, 1].map(() => dgram.createSocket('udp4')); for (const s of socks) await new Promise((r) => s.bind(0, '127.0.0.1', r));
  const [vp, ap] = socks.map((s) => s.address().port);
  const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-re', '-f', 'lavfi', '-i', `color=${color}:s=640x360:r=30`, '-re', '-f', 'lavfi', '-i', `sine=${tone}:r=48000`,
    '-map', '0:v', '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-g', '15', '-bsf:v', 'dump_extra', '-f', 'rtp', '-sdp_file', d + '/s.sdp', `rtp://127.0.0.1:${vp}?pkt_size=1200`,
    ...(sound ? ['-map', '1:a', '-c:a', 'aac', '-ac', '1', '-flags', '+global_header', '-f', 'rtp', `rtp://127.0.0.1:${ap}?pkt_size=1200`] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
  while (!sdp) { await new Promise((r) => setTimeout(r, 200)); try { const t = fs.readFileSync(d + '/s.sdp', 'utf8'); if (t.includes('m=video') && (!sound || t.includes('m=audio'))) sdp = t; } catch {} }
  let n = -1; const lines = []; for (const l of sdp.replace(/^SDP:\r?\n/, '').split(/\r?\n/)) { if (!l) continue; if (l.startsWith('m=')) { n++; lines.push(l.replace(/^(m=\w+) \d+/, '$1 0'), 'a=control:trackID=' + n); } else lines.push(l); }
  socks.forEach((s, i) => s.on('message', (m) => { const h = Buffer.from([0x24, i * 2, m.length >> 8, m.length & 255]); for (const c of clients) if (c.writableLength < 1e6) c.write(Buffer.concat([h, m])); }));
  const seen = [];
  const srv = tls.createServer({ key: fs.readFileSync(d + '/k.pem'), cert: fs.readFileSync(d + '/c.pem') }, (c) => {
    let buf = Buffer.alloc(0); c.on('error', () => {}); c.on('close', () => clients.delete(c));
    c.on('data', (b) => { buf = Buffer.concat([buf, b]); for (;;) {
      if (buf[0] === 0x24) { if (buf.length < 4 || buf.length < 4 + buf.readUInt16BE(2)) return; buf = buf.subarray(4 + buf.readUInt16BE(2)); continue; }
      const e = buf.indexOf('\r\n\r\n'); if (e < 0) return; const q = buf.subarray(0, e).toString(); buf = buf.subarray(e + 4);
      const [m, url] = q.split(' '), cs = (q.match(/CSeq: *(\d+)/i) || [])[1]; seen.push(m + ' ' + url);
      const say = (code, h = '', body = '') => c.write(`RTSP/1.0 ${code}\r\nCSeq: ${cs}\r\n${h}${body ? 'Content-Length: ' + Buffer.byteLength(body) + '\r\n' : ''}\r\n${body}`);
      if (!url.includes('/' + key)) say('404 Not Found'); else if (url.includes('enableSrtp')) say('461 Unsupported Transport');
      else if (m === 'OPTIONS') say('200 OK', 'Public: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN\r\n');
      else if (m === 'DESCRIBE') say('200 OK', `Content-Base: ${url}/\r\nContent-Type: application/sdp\r\n`, lines.join('\r\n') + '\r\n');
      else if (m === 'SETUP') say('200 OK', `Transport: ${(q.match(/Transport: *(.*)/i) || [])[1]}\r\nSession: 1234\r\n`);
      else if (m === 'PLAY') { say('200 OK', 'Session: 1234\r\n'); clients.add(c); } else say('200 OK', 'Session: 1234\r\n');
    } });
  });
  const listen = (p) => new Promise((r) => srv.listen(p, '127.0.0.1', r)); await listen(0); const port = srv.address().port;
  return { link: `rtsps://127.0.0.1:${port}/${key}?enableSrtp`, seen, cut() { srv.close(); for (const c of clients) c.destroy(); }, back: () => listen(port), stop() { ff.kill('SIGKILL'); srv.close(); for (const c of clients) c.destroy(); socks.forEach((s) => s.close()); fs.rmSync(d, { recursive: true, force: true }); } };
};
