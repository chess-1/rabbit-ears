'use strict';
// The heart of the channel. Thirty times a second it takes a picture and sound from the videos and/or the
// camera, fades between them, draws the text on top, and passes the result to one encoder that makes the stream.
const { spawn } = require('child_process'), fs = require('fs'), path = require('path');
const { FFMPEG } = require('./decoder');

// The Mac's video chip makes the streams, but other programs use it too, and now and then it stops answering. Then the processor does it for ten minutes:
// that always answers, and going straight back to a busy chip only hangs again. Every channel shares the chip, so they share this too.
const REST = +process.env.CHIP_REST || 600000;
const chip = { until: 0, hung() { this.until = Date.now() + REST; }, pick(encoder) { return encoder === 'h264_videotoolbox' && Date.now() < this.until ? 'libx264' : encoder; } };

class Mixer {
  constructor({ W, H, fps, main, graphics, cfg, dir, encoder }) {
    Object.assign(this, { W, H, fps, main, graphics, cfg, dir, encoder });
    this.frameBytes = W * H * 3 / 2; this.soundBytes = 48000 / fps * 4; this.silence = Buffer.alloc(this.soundBytes);
    this.status = 'off'; this.mix = 0; this.fade = null; this.camera = null; this.t = 0; this.onAirFrames = 0; this.notice = '';
    this.off = null; this.out = null; this.pool = []; this.waiting = 0; this.late = 0; this.shown = null; this.change = null; this.music = null;
    this.asleep = true; this.warm = 0; this.burst = 0; this.enc = null;            // nothing runs until someone watches: see Channel
    this.t0 = performance.now(); this.n = 0; this.loop();
  }
  // again: carrying on after it stopped or hung. The players are told that a new piece begins
  startEncoder(again) {
    const { W, H, fps, dir } = this, big = H > 720, by = this.by = chip.pick(this.encoder);
    const v = by === 'h264_videotoolbox'
      ? ['-c:v', 'h264_videotoolbox', '-realtime', '1', '-allow_sw', '1', '-profile:v', 'high', '-b:v', big ? '8M' : '5M']
      : ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-b:v', big ? '8M' : '4M', '-maxrate', big ? '9M' : '5M', '-bufsize', '8M'];
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin',
      '-probesize', '32', '-analyzeduration', '0', '-thread_queue_size', '64', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0',
      '-probesize', '32', '-analyzeduration', '0', '-thread_queue_size', '64', '-f', 's16le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3',
      '-vf', 'setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709',   // says what the colors already are. Without it a newer FFmpeg converts them, and everything looks dull
      ...v, '-g', String(fps), '-keyint_min', String(fps), '-sc_threshold', '0', '-bf', '0', '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv', '-c:a', 'aac', '-b:a', '160k',
      '-f', 'hls', '-hls_time', '1', '-hls_list_size', '20', '-hls_delete_threshold', '10', '-hls_start_number_source', 'epoch',
      '-hls_flags', 'delete_segments+independent_segments+omit_endlist+temp_file' + (again ? '+append_list+discont_start' : ''), '-hls_segment_filename', path.join(dir, 's%d.ts'), path.join(dir, 'live.m3u8')];
    const old = again ? null : this.enc; if (old) try { old.kill('SIGKILL'); } catch {}      // never two for one channel
    const p = this.enc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe', 'pipe'] }), v_ = this.into = p.stdin;
    let err = ''; p.stderr.on('data', (b) => { err = (err + b).slice(-1000); });
    v_.on('error', () => {}); p.stdio[3].on('error', () => {}); p.on('error', (e) => { err = e.message; });
    this.waiting = 0; this.pool = []; this.fed = this.t;
    p.on('close', () => { v_.destroy(); if (this.closed || this.enc !== p) return; console.error('The encoder stopped, restarting it. ' + err.trim()); setTimeout(() => { if (!this.closed && this.enc === p) this.startEncoder(true); }, 1000); });
  }
  clear() { try { for (const f of fs.readdirSync(this.dir)) fs.rmSync(path.join(this.dir, f), { force: true }); } catch {} }
  sleep() { this.asleep = true; const p = this.enc; this.enc = null; if (p) try { p.kill('SIGKILL'); this.into.destroy(); } catch {} this.clear(); this.out = this.shown = this.change = null; this.pool = []; if (this.music) this.music.close(); this.music = null; }
  // back: how many pictures to make right away, so a viewer has something to play at once
  wake(back, look) { this.asleep = false; this.looking = !!look; this.clear(); if (!look) this.startEncoder(); this.back = look ? 0 : back; this.warm = performance.now() + 4000; this.burst = 0; }
  // looking: only the console sees it, so pictures are made but no stream. And back, when someone watches
  stream(on) { if (on !== this.looking) return; this.looking = !on; if (this.asleep) return; const p = this.enc; this.enc = null; if (p) try { p.kill('SIGKILL'); this.into.destroy(); } catch {} this.clear(); this.waiting = 0; this.pool = []; if (on) this.startEncoder(); }
  loop() {
    if (this.closed) return;
    const due = Math.floor((performance.now() - this.t0) * this.fps / 1000);
    if (due - this.n > this.fps * 4) this.n = due - 1;                 // the Mac slept: skip ahead, don't race
    if (this.burst) { if (due - this.n < 2) this.burst = 0; else if (performance.now() > this.burst) { this.n = due - 1; this.burst = 0; } else if (this.main.hungry || this.waiting > 20) return void setTimeout(() => this.loop(), 4); }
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
    if (this.asleep) return; this.t++;
    const live = this.status === 'live', camOn = live && (this.mix > 0 || !!this.fade && this.fade.end === 1);
    const cam = this.camera ? this.camera.next(camOn) : { frame: null, sound: null };
    let frame = this.off, sound = this.silence, tag = '';
    if (live) {
      if (this.fade) { const f = this.fade; f.n++; this.mix = f.from + (f.end - f.from) * f.n / f.total; if (f.n >= f.total) { this.mix = f.end; this.fade = null; } }
      this.watchCamera();
      const m = this.mix, needV = m < 1, vid = needV ? this.main.next() : null;
      if (this.warm && vid && !vid.frame && performance.now() < this.warm) return;   // just woken: wait for the first picture
      const vf = this.pass(vid && vid.frame) || this.off, camLost = !this.camera || Date.now() - (this.camera.dec ? this.camera.dec.lastFrameAt : 0) > 4000;
      const cf = !camLost && cam.frame || this.off;
      if (m >= 0.5 && cf !== this.off) tag = 'LIVE';                    // only a camera is live, videos and pictures are not
      const cs = this.cfg.cameraSound && !camLost && cam.sound || this.silence, vs = this.music ? this.music.read(this.soundBytes, this.cfg.clips.music.volume) || this.silence : this.soften(vid && vid.sound) || this.silence;
      if (m <= 0) { frame = vf; sound = vs; } else if (m >= 1) { frame = cf; sound = cs; }
      else { frame = this.blend(vf, cf, m); sound = this.blendSound(vs, cs, m); }
      this.onAirFrames++;
    }                                                                  // paused looks the same as off air to viewers, and picks up where it was
    if (!frame) return;
    if (this.warm) { this.warm = 0; if (this.back) { this.n -= this.back; this.burst = performance.now() + 6000; } }
    if (this.waiting > this.fps && this.t - this.fed > this.fps * 4) { const was = this.by; if (was === 'h264_videotoolbox') chip.hung(); console.error(`${new Date().toLocaleString('en-US')}  The encoder hung, starting it again${was === 'h264_videotoolbox' ? ' without the video chip' : ''}.`); const p = this.enc, v = this.into; this.startEncoder(true); try { p.kill('SIGKILL'); v.destroy(); } catch {} return; }
    if (this.waiting > this.fps) { this.late++; return; }               // encoder is behind: skip picture and sound together
    const out = this.pool.pop() || Buffer.allocUnsafe(this.frameBytes);
    frame.copy(out);
    if (live && this.mix <= 0 && this.main.paint) this.main.paint(out);
    else if (live && this.graphics.always && !this.main.clips && (this.mix > 0 || (!this.main.wait || this.main.ad) && frame !== this.off)) this.graphics.layBadge(out);      // your logo on every channel, if you want it. Up next has it already
    if (live) this.graphics.draw(out, this.t, { message: this.cfg.messageOn, ticker: this.cfg.tickerOn, speed: this.cfg.speed, tickerSpeed: this.cfg.tickerSpeed, tag, glass: this.graphics.isGlass(this.cfg) });
    this.out = out; if (this.t < this.metered) this.level = loudness(sound);
    const p = this.enc; if (!p || !this.into.writable || p.exitCode !== null) return;
    this.waiting++;
    this.into.write(out, () => { if (this.enc !== p) return; this.waiting--; this.fed = this.t; if (this.pool.length < 6 && out !== this.out) this.pool.push(out); });
    p.stdio[3].write(sound);
  }
  // From one video to the next. The last picture of the old one gives way to the new one as it starts, so start times don't move.
  pass(f) {
    const m = this.main, o = this.cfg.between, was = this.shown; if (!f || m.scene === undefined) { this.shown = f; this.scene = m.scene; this.change = null; return f; }
    if (this.scene !== m.scene) { if (f === was) return f; this.scene = m.scene; this.change = was && o && o.kind !== 'cut' ? { from: was, n: 0, total: Math.max(2, Math.round(o.seconds * this.fps)) } : null; }
    this.shown = f; const c = this.change; if (!c) return f; c.n++; if (c.n >= c.total) { this.change = null; return f; }
    const k = c.n / c.total; return this.effect(o.kind, c.from, f, k * k * (3 - 2 * k));
  }
  effect(kind, a, b, k) {
    const { W, H } = this, S = W * H, o = this.passBuf ||= Buffer.allocUnsafe(this.frameBytes);
    if (kind === 'black') { const src = k < 0.5 ? a : b, g = Math.round(Math.abs(1 - 2 * k) * 256), y = 16 * (256 - g), c = 128 * (256 - g); for (let i = 0; i < S; i++) o[i] = (src[i] * g + y) >> 8; for (let i = S, n = o.length; i < n; i++) o[i] = (src[i] * g + c) >> 8; return o; }
    if (kind === 'slide' || kind === 'wipe') {
      const lean = kind === 'wipe' ? H * 0.28 : 0, row = (base, w, y, h) => { const x = Math.max(0, Math.min(W, k * (W + lean) - lean * (y / h))), e = Math.round(x / 2) * 2 * w / W, at = base + y * w; if (kind === 'slide') { a.copy(o, at, at + e, at + w); b.copy(o, at + w - e, at, at + e); } else { b.copy(o, at, at, at + e); a.copy(o, at + e, at + e, at + w); } };
      for (let y = 0; y < H; y++) row(0, W, y, H); for (let p = 0; p < 2; p++) for (let y = 0; y < H / 2; y++) row(S + p * S / 4, W / 2, y, H / 2); return o;
    }
    const q = Math.round(k * 256), j = 256 - q; for (let i = 0, n = o.length; i < n; i++) o[i] = (a[i] * j + b[i] * q) >> 8; return o;
  }
  // The sound goes down at the end of a video and comes up with the next one.
  soften(s) {
    const o = this.cfg.between; if (!s || !o || o.kind === 'cut' || this.main.left === undefined) return s; const c = this.change, half = o.seconds / 2, g = Math.max(0, Math.min(1, this.main.left / half, c ? c.n / c.total * 2 : 1)); if (g >= 1) return s;
    for (let i = 0; i < s.length; i += 2) s.writeInt16LE(Math.round(s.readInt16LE(i) * g), i); return s;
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
  start() { if (this.status === 'off') { this.onAirFrames = 0; this.shown = null; if (this.mix < 1) this.main.play(); } this.status = 'live'; }
  pause() { if (this.status === 'live') this.status = 'paused'; }
  stop() { this.status = 'off'; this.fade = null; this.mix = 0; this.main.reset(); }
  setMain(m) { if (m === this.main) return; const old = this.main; this.main = m; if (this.status !== 'off' && (this.mix < 1 || this.fade)) m.play(); old.reset(); }
  // Small raw picture for the control room monitors.
  small(f) { const { W, H } = this; return shrink(f, W, H); }
  preview(which) {
    const f = which === 'program' ? this.out : which === 'camera' ? this.camera && this.camera.ready && this.camera.last : this.main.last;
    return f ? this.small(f) : null;
  }
  close() { this.closed = true; if (this.music) this.music.close(); this.main.reset(); if (this.camera) this.camera.stop(); try { this.enc.kill('SIGKILL'); this.into.destroy(); } catch {} }
}
// The loudest moment of a piece of sound, left and right, 0 to 255 each. In one number: right is the upper half
function loudness(b) { let l = 0, r = 0; for (let i = 0, n = b ? b.length - 3 : 0; i < n; i += 12) { const x = Math.abs(b.readInt16LE(i)), y = Math.abs(b.readInt16LE(i + 2)); if (x > l) l = x; if (y > r) r = y; } return Math.min(255, l >> 7) | Math.min(255, r >> 7) << 8; }
// Each small dot is the middle of the four around it, so lines and letters stay calm. Any size to any size
const maps = new Map();
function shrink(f, W, H, w = 320, h = 180) {
  const key = W + 'x' + H + '>' + w + 'x' + h; let m = maps.get(key);
  if (!m) { const at = (big, small) => Uint32Array.from({ length: small }, (_, i) => Math.min(big - 2, Math.max(0, Math.round((i + 0.5) * big / small) - 1))); maps.set(key, m = [at(W, w), at(H, h), at(W / 2, w / 2), at(H / 2, h / 2)]); }
  const o = Buffer.allocUnsafe(w * h * 3 / 2), [X, Y, CX, CY] = m, S = W * H, U = W / 2; let k = 0;
  for (let y = 0; y < h; y++) { const r = Y[y] * W; for (let x = 0; x < w; x++) { const a = r + X[x], b = a + W; o[k++] = (f[a] + f[a + 1] + f[b] + f[b + 1] + 2) >> 2; } }
  for (let p = 0; p < 2; p++) for (let y = 0; y < h / 2; y++) { const r = S + p * (S >> 2) + CY[y] * U; for (let x = 0; x < w / 2; x++) o[k++] = f[r + CX[x]]; }
  return o;
}
module.exports = { Mixer, shrink, chip, loudness };
