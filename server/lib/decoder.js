'use strict';
// Runs one ffmpeg that turns a file or camera into raw pictures and sound we can mix.
const { spawn } = require('child_process'), net = require('net'), os = require('os');
const FFMPEG = process.env.FFMPEG || 'ffmpeg', CHIP = process.env.VIDEO_CHIP ? process.env.VIDEO_CHIP === '1' : process.platform === 'darwin';

// Reads what a program sends straight into the picture it belongs to, instead of into thousands of small pieces that are copied and thrown away.
// If this version of Node can't, null: the ordinary way is used.
function straight(p, room, got) {
  const h = p.stdout && p.stdout._handle; if (process.env.STRAIGHT === '0' || !h || typeof h.useUserBuffer !== 'function') return null;
  try { const v = new net.Socket({ handle: h, readable: true, writable: false, onread: { buffer: room, callback: (n) => { got(n); return true; } } }), old = p.stdout; old._handle = null; v.on('error', () => {}); v.on('close', () => old.destroy()); v.resume(); return v; } catch (e) { console.error('Pictures are read the ordinary way: ' + e.message); return null; }
}
let made = 0;      // every picture has its own number, so two in the same place are not taken for one
class Decoder {
  // big: let the Mac's video chip do the work. If it can't, the same file is opened again without it.
  constructor({ input, w, h, fps, audio, live, big, quiet }) {
    this.frameBytes = w * h * 3 / 2;
    this.frames = []; this.part = null; this.partLen = 0; this.free = []; this.out = [];      // pictures are used again: one is three megabytes at 1080p, and new ones thirty times a second keep the computer busy cleaning up
    this.audio = []; this.audioLen = 0;
    this.maxFrames = h > 720 ? 14 : 20; this.maxAudio = 48000 * 4 * 2;
    this.live = live; this.hasAudio = audio; this.ended = false; this.err = ''; this.lastFrameAt = 0; this.got = 0; this.starve = 0;
    // extra pictures are dropped first, so they are never resized
    const vf = `fps=${fps},scale=${w}:${h}:force_original_aspect_ratio=decrease${quiet ? ':flags=bilinear' : ''}:out_color_matrix=bt709:out_range=tv,pad=${w}:${h}:-1:-1:black,setsar=1,format=yuv420p`;
    this.open = (chip) => {
    const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', ...(chip ? ['-hwaccel', 'videotoolbox'] : []), ...(quiet ? ['-threads', '2', '-skip_loop_filter', 'noref'] : []), ...input,
      '-map', '0:v:0', '-vf', vf, '-f', 'rawvideo', 'pipe:1'];
    // aresample pads gaps so sound stays lined up with the picture
    if (audio) args.push('-map', '0:a:0', '-af', 'aresample=48000:async=1:first_pts=0', '-ac', '2', '-f', 's16le', 'pipe:3');
    this.p = spawn(FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
    if (quiet && this.p.pid) try { os.setPriority(this.p.pid, 10); } catch {}      // what people watch goes first
    const p = this.p, v = this.v = straight(p, () => this.room(), (n) => { if (this.v === v) this.arrived(n); }) || p.stdout; if (v === p.stdout) v.on('data', (b) => { if (this.v === v) this.onVideo(b); });
    this.p.stdio[3].on('data', (b) => { this.audio.push(b); this.audioLen += b.length; this.flow(); });
    this.p.stdio[3].on('end', () => { if (this.p === p) this.soundOver = true; });
    this.p.stderr.on('data', (b) => { this.err = (this.err + b).slice(-4000); });
    this.p.on('error', (e) => { this.err = e.message; this.ended = true; });
    p.on('close', () => { if (this.p !== p) return; if (chip && !this.got && !this.ended) { this.audio = []; this.audioLen = 0; this.soundOver = false; this.part = null; return this.open(false); } this.ended = true; });
    for (const s of [v, this.p.stdio[3], this.p.stderr]) s.on('error', () => {});
    };
    this.open(CHIP && big);
  }
  // Where the next bytes go: the rest of the picture being filled
  room() { if (!this.part) { this.part = this.free.pop() || Buffer.allocUnsafeSlow(this.frameBytes); this.partLen = 0; } return this.part.subarray(this.partLen); }
  arrived(n) { if (this.over) return; this.partLen += n; if (this.partLen >= this.frameBytes) this.whole(); this.flow(); }
  whole() { this.part.n = ++made; this.frames.push(this.part); this.part = null; this.got++; this.starve = 0; this.lastFrameAt = Date.now(); }
  onVideo(b) {
    if (this.over) return;
    let o = 0;
    while (o < b.length) {
      if (!this.part) { this.room(); }
      const n = Math.min(b.length - o, this.frameBytes - this.partLen);
      b.copy(this.part, this.partLen, o, o + n); this.partLen += n; o += n;
      if (this.partLen === this.frameBytes) this.whole();
    }
    this.flow();
  }
  // Slow ffmpeg down when we have enough buffered, but never starve one stream while holding the other.
  flow() {
    if (this.live) return;
    const v = this.v, a = this.p.stdio[3];
    const vFull = this.frames.length >= this.maxFrames, aFull = this.audioLen >= this.maxAudio;
    const aHungry = this.hasAudio && !this.soundOver && this.audioLen < 19200 && this.frames.length < 90,         // the sound of a video can end long before its picture: don't pile up pictures waiting for it
      vHungry = this.frames.length < 3;
    if (vFull && !aHungry) v.pause(); else if (v.isPaused()) v.resume();
    if (aFull && !vHungry) a.pause(); else if (a.isPaused()) a.resume();
  }
  // Asked this many times in a row with nothing to give: the program behind it hangs, or can't get at the file. Counted, not timed, so a sleeping Mac doesn't matter
  get stuck() { return !this.ended && this.starve > (this.got ? 150 : 360); }
  get done() { return this.ended && !this.frames.length; }
  // A picture and its sound must leave together, or they drift apart. Wait briefly for late sound.
  ready(bytes) {
    if (!this.frames.length) { this.starve++; return false; }
    if (!this.hasAudio || this.soundOver || this.ended || this.audioLen >= bytes) { this.waited = 0; return true; }
    this.waited = (this.waited || 0) + 1; this.flow();
    return this.waited > 30;
  }
  // The last few given out stay as they are, since someone may still be showing them. When this stops, nothing is written to any of them again
  frame() { const f = this.frames.shift(); if (f) { this.out.push(f); if (this.out.length > 4) this.free.push(this.out.shift()); } this.flow(); return f; }
  sound(bytes) {
    const out = Buffer.alloc(bytes); let o = 0;
    while (o < bytes && this.audio.length) {
      const c = this.audio[0], n = Math.min(c.length, bytes - o);
      c.copy(out, o, 0, n); o += n;
      if (n === c.length) this.audio.shift(); else this.audio[0] = c.subarray(n);
    }
    this.audioLen -= o; this.flow(); return out;
  }
  // For a live camera: throw away anything old so we stay close to real time.
  trim(maxFrames, bytesPerFrame) {
    let drop = this.frames.length - maxFrames;
    if (drop > 0) this.free.push(...this.frames.splice(0, drop));
    const extra = this.audioLen - (maxFrames + 6) * bytesPerFrame;
    if (extra > 0) this.sound(extra - extra % 4);
  }
  stop() { this.over = true; this.free = []; this.out = []; this.part = null; this.frames = []; this.audio = []; this.audioLen = 0; this.ended = true; try { this.p.kill('SIGKILL'); this.v.destroy(); } catch {} }
}

function probe(file) {
  return new Promise((resolve) => {
    let out = '';
    const p = spawn(FFMPEG, ['-hide_banner', '-nostdin', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    p.stderr.on('data', (b) => { out = (out + b).slice(-20000); });
    p.on('error', () => resolve({ ok: false }));
    p.on('close', () => {
      const z = /Stream #.*Video:.*?[ ,](\d{3,5})x(\d{3,5})/.exec(out), m = out.match(/Duration: (\d+):(\d+):(\d+\.?\d*)/);
      resolve({ ok: /Stream #.*Video:/.test(out), audio: /Stream #.*Audio:/.test(out), big: !!z && z[1] * z[2] > 1280 * 720 * 1.1, seconds: m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0 });
    });
  });
}
module.exports = { Decoder, probe, FFMPEG };
