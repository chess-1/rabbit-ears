'use strict';
// A live RTSP or RTSPS camera. UniFi consoles use a self-signed certificate, so for rtsps links we open the
// encrypted connection ourselves and hand ffmpeg a private, local-only copy of the stream.
const net = require('net'), tls = require('tls');
const { Decoder } = require('./decoder');

function parseLink(link) {
  let u; try { u = new URL(String(link).trim()); } catch { return null; }
  return (u.protocol === 'rtsps:' || u.protocol === 'rtsp:') && u.hostname ? u : null;
}
const shown = (link) => { const u = parseLink(link); return u ? `${u.protocol}//${u.host}, key hidden` : 'Unreadable link'; };

class Camera {
  constructor({ link, name, w, h, fps }) {
    Object.assign(this, { link, name, w, h, fps, audio: true, stopped: false, error: '', tries: 0 });
    this.bytesPerFrame = 48000 / fps * 4; this.last = null; this.lastAt = 0;
    this.open();
    this.watch = setInterval(() => this.check(), 1000);
  }
  async open() {
    this.tries++; this.openedAt = Date.now(); this.netError = '';
    const u = parseLink(this.link);
    if (!u) { this.error = 'This link is not a camera link.'; return; }
    // enableSrtp asks for a second layer of encryption ffmpeg can't read; the connection itself stays encrypted.
    u.searchParams.delete('enableSrtp');
    let url = u.toString();
    if (u.protocol === 'rtsps:') {
      const port = await this.tunnel(u.hostname.replace(/^\[|\]$/g, ''), +u.port || 322);
      if (this.stopped) return;
      const auth = u.username ? `${u.username}:${u.password}@` : '';
      url = `rtsp://${auth}127.0.0.1:${port}${u.pathname}${u.search}`;
    }
    this.dec = new Decoder({ input: ['-rtsp_transport', 'tcp', '-fflags', 'nobuffer', '-i', url], w: this.w, h: this.h, fps: this.fps, audio: this.audio, live: true });
  }
  tunnel(host, port) {
    this.closeTunnel();
    return new Promise((resolve) => {
      this.srv = net.createServer((local) => {
        const far = tls.connect({ host, port, rejectUnauthorized: false, servername: net.isIP(host) ? undefined : host, timeout: 8000 });
        far.on('timeout', () => { if (!far.authorized && !far.getProtocol()) { this.netError = 'timeout'; far.destroy(); } });
        far.on('error', (e) => { this.netError = e.code || e.message; local.destroy(); });
        local.on('error', () => far.destroy());
        far.on('close', () => local.destroy()); local.on('close', () => far.destroy());
        local.pipe(far); far.pipe(local);
      });
      this.srv.listen(0, '127.0.0.1', () => resolve(this.srv.address().port));
    });
  }
  closeTunnel() { if (this.srv) { this.srv.close(); this.srv = null; } }
  check() {
    const d = this.dec; if (!d || this.stopped) return;
    const quiet = Date.now() - Math.max(d.lastFrameAt, this.openedAt);
    if (!d.ended && quiet < 12000) return;
    if (this.audio && !d.got && /matches no streams|does not contain any stream/i.test(d.err)) { this.audio = false; d.stop(); this.open(); return; }
    this.error = this.explain(d.err + ' ' + this.netError);
    if (quiet < 2000) return;             // short wait before trying again
    d.stop(); this.dec = null; this.open();
  }
  explain(s) {
    if (/401|Unauthorized/i.test(s)) return 'The camera refused the link. Copy it again from UniFi Protect.';
    if (/404|not found/i.test(s)) return 'No camera at that link. Check that RTSPS is still turned on.';
    if (/ECONNREFUSED|refused/i.test(s)) return 'The console refused the connection. Check the address and port.';
    if (/EHOSTUNREACH|ENETUNREACH|No route/i.test(s)) return 'This Mac can\'t reach the console. Check the network, and allow Local Network access in System Settings.';
    if (/ENOTFOUND|resolve/i.test(s)) return 'That address was not found.';
    if (/ENOENT/i.test(s)) return 'ffmpeg is not installed.';
    return 'No picture from the camera yet. Trying again.';
  }
  get ready() { return !!this.dec && Date.now() - this.dec.lastFrameAt < 3000; }
  get state() { return this.ready ? 'ready' : this.error ? 'error' : 'connecting'; }
  // Called every tick, on air or not, so the camera is always warm and up to date.
  next(onAir) {
    const d = this.dec, n = this.bytesPerFrame;
    if (!d) return { frame: this.last, sound: null };
    d.trim(onAir ? 8 : 2, n);
    const f = d.frame(); if (f) { this.last = f; this.error = ''; }
    return { frame: this.last, sound: d.sound(n) };
  }
  stop() { this.stopped = true; clearInterval(this.watch); if (this.dec) this.dec.stop(); this.closeTunnel(); }
}
module.exports = { Camera, parseLink, shown };
