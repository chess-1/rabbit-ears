'use strict';
// The heart of the channel. Thirty times a second it takes a picture and sound from the videos and/or the
// camera, fades between them, draws the text on top, and passes the result to one encoder that makes the stream.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { FFMPEG } = require('./decoder');

class Mixer {
  constructor({ W, H, fps, main, graphics, cfg, dir, encoder }) {
    Object.assign(this, { W, H, fps, main, graphics, cfg, dir, encoder });
    this.frameBytes = W * H * 3 / 2; this.soundBytes = 48000 / fps * 4; this.silence = Buffer.alloc(this.soundBytes);
    this.status = 'off'; this.mix = 0; this.fade = null; this.camera = null; this.t = 0; this.onAirFrames = 0; this.notice = '';
    this.off = null; this.out = null; this.pool = []; this.waiting = 0; this.late = 0;
    this.startEncoder(); this.t0 = performance.now(); this.n = 0; this.loop();
  }
  startEncoder() {
    const { W, H, fps, dir } = this, big = H > 720;
    const v = this.encoder === 'h264_videotoolbox'
      ? ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-allow_sw', '1', '-profile:v', 'high', '-b:v', big ? '8M' : '5M']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-b:v', big ? '8M' : '4M', '-maxrate', big ? '9M' : '5M', '-bufsize', '8M'];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-thread_queue_size', '64', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
      '-thread_queue_size', '64', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3',
      ...v, '-g', String(fps), '-keyint_min', String(fps), '-sc_threshold', '0', '-bf', '0', '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '160k',
      '-f', 'hls', '-hls_time', '1', '-hls_list_size', '12', '-hls_delete_threshold', '6', '-hls_start_number_source', 'epoch',
      '-hls_flags', 'delete_segments+independent_segments+omit_endlist+temp_file', '-hls_segment_filename', path.join(dir, 's%d.ts'), path.join(dir, 'live.m3u8')];
    const p = this.enc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe', 'pipe'] });
    let err = ''; p.stderr.on('data', (b) => { err = (err + b).slice(-1000); });
    p.stdin.on('error', () => {}); p.stdio[3].on('error', () => {}); p.on('error', (e) => { err = e.message; });
    this.waiting = 0; this.pool = [];
    p.on('close', () => { if (this.closed || this.enc !== p) return; console.error('The encoder stopped, restarting it. ' + err.trim()); setTimeout(() => { if (!this.closed) this.startEncoder(); }, 1000); });
  }
  loop() {
    if (this.closed) return;
    const due = Math.floor((performance.now() - this.t0) * this.fps / 1000);
    if (due - this.n > this.fps * 2) this.n = due - 1;                 // the Mac slept: skip ahead, don't race
    for (let k = 0; k < 3 && this.n < due; k++) { this.n++; this.tick(); }
    setTimeout(() => this.loop(), Math.max(1, this.t0 + (this.n + 1) * 1000 / this.fps - performance.now()));
  }
  get program() { return this.mix >= 1 ? 'camera' : this.mix <= 0 ? 'videos' : 'fading'; }
  startFade(to, seconds) {
    const end = to === 'camera' ? 1 : 0;
    if (!seconds) { this.mix = end; this.fade = null; return; }
    this.fade = { from: this.mix, end, n: 0, total: Math.max(1, Math.round(seconds * this.fps * Math.abs(end - this.mix) || 1)) };
  }
  tick() {
    this.t++;
    const live = this.status === 'live', camOn = live && (this.mix > 0 || !!this.fade && this.fade.end === 1);
    const cam = this.camera ? this.camera.next(camOn) : { frame: null, sound: null };
    let frame = this.off, sound = this.silence, tag = '';
    if (live) {
      if (this.fade) { const f = this.fade; f.n++; this.mix = f.from + (f.end - f.from) * f.n / f.total; if (f.n >= f.total) { this.mix = f.end; this.fade = null; } }
      this.watchCamera();
      const m = this.mix, needV = m < 1, vid = needV ? this.main.next() : null;
      const vf = vid && vid.frame || this.off, camLost = !this.camera || Date.now() - (this.camera.dec ? this.camera.dec.lastFrameAt : 0) > 4000;
      const cf = !camLost && cam.frame || this.off;
      if (m >= 0.5 && cf !== this.off) tag = 'LIVE';                    // only a camera is live, videos and pictures are not
      const cs = this.cfg.cameraSound && !camLost && cam.sound || this.silence, vs = vid && vid.sound || this.silence;
      if (m <= 0) { frame = vf; sound = vs; } else if (m >= 1) { frame = cf; sound = cs; }
      else { frame = this.blend(vf, cf, m); sound = this.blendSound(vs, cs, m); }
      this.onAirFrames++;
    }                                                                  // paused looks the same as off air to viewers, and picks up where it was
    if (!frame) return;
    if (this.waiting > this.fps) { this.late++; return; }               // encoder is behind: skip picture and sound together
    const out = this.pool.pop() || Buffer.allocUnsafe(this.frameBytes);
    frame.copy(out);
    if (live && this.mix <= 0 && this.main.paint) this.main.paint(out);
    if (live) this.graphics.draw(out, this.t, { message: this.cfg.messageOn, ticker: this.cfg.tickerOn, speed: this.cfg.speed, tag });
    this.out = out;
    const p = this.enc; if (!p.stdin.writable || p.exitCode !== null) return;
    this.waiting++;
    p.stdin.write(out, () => { if (this.enc !== p) return; this.waiting--; if (this.pool.length < 6 && out !== this.out) this.pool.push(out); });
    p.stdio[3].write(sound);
  }
  watchCamera() {
    if (this.mix <= 0 || this.fade && this.fade.end === 0) return;
    const c = this.camera, gone = !c || Date.now() - (c.dec ? c.dec.lastFrameAt : 0) > 4000;
    if (!gone || this.cfg.onDrop !== 'videos' || !this.main.playable.length) return;
    this.notice = `${c ? c.name : 'The camera'} dropped out, so the ${this.cfg.plays} are back on.`;
    this.startFade('videos', 1);
  }
  blend(a, b, m) {
    const o = this.blendBuf ||= Buffer.allocUnsafe(this.frameBytes), k = Math.round(m * 256), j = 256 - k;
    for (let i = 0, n = o.length; i < n; i++) o[i] = (a[i] * j + b[i] * k) >> 8;
    return o;
  }
  blendSound(a, b, m) {
    const o = Buffer.allocUnsafe(this.soundBytes);
    for (let i = 0; i < o.length; i += 2) o.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(a.readInt16LE(i) * (1 - m) + b.readInt16LE(i) * m))), i);
    return o;
  }
  start() { if (this.status === 'off') { this.onAirFrames = 0; if (this.mix < 1) this.main.play(); } this.status = 'live'; }
  pause() { if (this.status === 'live') this.status = 'paused'; }
  stop() { this.status = 'off'; this.fade = null; this.mix = 0; this.main.reset(); }
  setMain(m) { if (m === this.main) return; const old = this.main; this.main = m; if (this.status !== 'off' && (this.mix < 1 || this.fade)) m.play(); old.reset(); }
  // Small raw picture for the control room monitors.
  preview(which) {
    const f = which === 'program' ? this.out : which === 'camera' ? this.camera && this.camera.ready && this.camera.last : this.main.last;
    if (!f) return null;
    const { W, H } = this, w = 320, h = 180, s = W / w, o = Buffer.allocUnsafe(w * h * 3 / 2); let k = 0;
    for (let y = 0; y < h; y++) for (let x = 0, r = y * s * W; x < w; x++) o[k++] = f[r + x * s];
    for (let p = 0; p < 2; p++) for (let y = 0; y < h / 2; y++) for (let x = 0, r = W * H * (1 + p / 4) + y * s * W / 2; x < w / 2; x++) o[k++] = f[r + x * s];
    return o;
  }
  close() { this.closed = true; this.main.reset(); if (this.camera) this.camera.stop(); try { this.enc.kill('SIGKILL'); } catch {} }
}
module.exports = { Mixer };
