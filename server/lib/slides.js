'use strict';
// Pictures from one or more folders, each shown for a while with a soft fade to the next.
// It answers the same calls as the video list, so the mixer doesn't care which one it is playing.
const fs = require('fs'), path = require('path'), os = require('os'), { execFile, spawn } = require('child_process');
const { FFMPEG } = require('./decoder');
const TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.bmp', '.tif', '.tiff', '.gif']), LIMIT = 20000;

// Phones save pictures sideways with a note saying which way is up. Read that note.
function turn(buf) {
  if (buf.length < 12 || buf.readUInt16BE(0) !== 0xffd8) return 1;
  let p = 2;
  while (p + 4 < buf.length && buf[p] === 0xff) {
    const mark = buf[p + 1], len = buf.readUInt16BE(p + 2); if (mark === 0xda) break;
    if (mark === 0xe1 && buf.toString('latin1', p + 4, p + 8) === 'Exif' && p + 18 < buf.length) {
      const t = p + 10, le = buf.toString('latin1', t, t + 2) === 'II', r16 = (o) => o + 2 <= buf.length ? (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o)) : 0, r32 = (o) => o + 4 <= buf.length ? (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o)) : 0;
      const d = t + r32(t + 4); for (let i = 0, n = r16(d); i < n && i < 200; i++) if (r16(d + 2 + i * 12) === 0x0112) return r16(d + 10 + i * 12) || 1;
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}
const TURN = { 2: 'hflip,', 3: 'hflip,vflip,', 4: 'vflip,', 5: 'transpose=0,', 6: 'transpose=1,', 7: 'transpose=3,', 8: 'transpose=2,' };
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { timeout: 30000 }, (e) => e ? no(e) : ok()));

async function render(file, w, h) {
  let src = file, tmp = null;
  try {
    if (/\.hei[cf]$/i.test(file)) {
      if (process.platform !== 'darwin') throw new Error('HEIC pictures need a Mac');
      tmp = path.join(os.tmpdir(), `hc-${process.pid}-${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`); await run('sips', ['-s', 'format', 'jpeg', file, '--out', tmp]); src = tmp;
    }
    const f = await fs.promises.open(src), head = Buffer.alloc(131072), { bytesRead } = await f.read(head, 0, head.length, 0); await f.close();
    // the picture whole, over a soft dim copy of itself, so upright pictures have no black sides
    const vf = `${TURN[turn(head.subarray(0, bytesRead))] || ''}split[a][b];[a]scale=24:14,scale=${w}:${h}:flags=bicubic:out_color_matrix=bt709:out_range=tv,format=yuv420p,lutyuv=y=16+(val-16)*0.55[bg];[b]scale=${w}:${h}:force_original_aspect_ratio=decrease:flags=lanczos:out_color_matrix=bt709:out_range=tv,format=yuv420p[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p`;
    return await new Promise((ok, no) => {
      const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-noautorotate', '-i', src, '-frames:v', '1', '-filter_complex', vf, '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 }), out = []; let err = '';
      p.stdout.on('data', (b) => out.push(b)); p.stderr.on('data', (b) => { err += b; }); p.on('error', no);
      p.on('close', () => { const b = Buffer.concat(out); if (b.length === w * h * 1.5) ok(b); else no(new Error(err.slice(0, 200) || 'unreadable')); });
    });
  } finally { if (tmp) fs.rm(tmp, { force: true }, () => {}); }
}

class Slides {
  constructor({ cfg, w, h, fps, files }) { Object.assign(this, { cfg, w, h, fps, files: files ? [...files] : [], notes: {}, bad: new Set(), last: null, cur: null, n: 0, queue: [] }); if (files) return; this.scan(); this.timer = setInterval(() => this.scan(), 60000); }
  get o() { return this.cfg.pictures; }
  get playable() { return this.files; }
  get playing() { return !!this.now; }
  async scan() {
    if (this.scanning) { this.again = true; return; } this.scanning = true;
    const all = [], notes = {}, seen = new Set();
    const walk = async (dir, depth, tally) => {
      const list = await fs.promises.readdir(dir, { withFileTypes: true }); let any = false;
      for (const e of list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
        if (e.name.startsWith('.') || all.length >= LIMIT) continue; const p = path.join(dir, e.name);
        if (e.isFile() && TYPES.has(path.extname(e.name).toLowerCase())) { any = true; if (!seen.has(p)) { seen.add(p); all.push(p); tally.n++; } }
        else if (e.isDirectory() && this.o.inside && depth < 10 && !/\.(photoslibrary|app|aplibrary)$/i.test(e.name)) await walk(p, depth + 1, tally).catch(() => {});
      }
      if (any && depth) tally.dirs++;
    };
    for (const f of this.o.folders) { const t = { n: 0, dirs: 0 }; try { await walk(f, 0, t); notes[f] = `${t.n.toLocaleString('en-US')} ${t.n === 1 ? 'picture' : 'pictures'}${t.dirs ? `, including ${t.dirs} ${t.dirs === 1 ? 'folder' : 'folders'} inside` : ''}`; } catch (e) { notes[f] = e.code === 'ENOENT' ? 'This folder is gone or not connected.' : 'This folder can\'t be opened. Check Files and Folders in Privacy settings.'; } }
    this.files = all.filter((p) => !this.bad.has(p)); this.notes = notes; const have = new Set(this.files); this.queue = this.queue.filter((p) => have.has(p)); this.scanning = false;
    if (this.again) { this.again = false; this.scan(); }
  }
  pick() {
    if (!this.queue.length) {
      this.queue = [...this.files]; if (this.o.shuffle) for (let i = this.queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]]; }
      if (this.queue.length > 1 && this.queue[0] === this.cur) this.queue.push(this.queue.shift());
    }
    return this.queue.shift();
  }
  load() {
    if (this.loading || this.up || !this.files.length) return; const file = this.pick(), run_ = this.run; if (!file) return; this.loading = true;
    render(file, this.w, this.h).then((frame) => { if (this.run === run_) this.up = { file, frame }; }, () => { this.bad.add(file); this.files = this.files.filter((f) => f !== file); }).finally(() => { this.loading = false; });
  }
  play() { this.reset(); this.load(); }
  reset() { this.run = (this.run || 0) + 1; this.now = this.up = null; this.cur = null; this.last = null; this.n = 0; this.queue = []; }
  next() {
    if (!this.now) { if (this.up) { this.now = this.up; this.up = null; this.cur = this.now.file; this.n = 0; this.last = this.now.frame; } else this.load(); return { frame: this.last, sound: null }; }
    this.load(); const hold = this.o.seconds * this.fps, fade = this.fps; this.n++;
    if (this.n > hold && this.up) {
      const k = Math.round(Math.min(1, (this.n - this.from) / fade) * 256); if (!this.from) { this.from = this.n; return { frame: this.last, sound: null }; }
      if (k >= 256) { this.now = this.up; this.up = null; this.cur = this.now.file; this.n = 0; this.from = 0; this.last = this.now.frame; }
      else { const a = this.now.frame, b = this.up.frame, o = this.buf ||= Buffer.allocUnsafe(a.length), j = 256 - k; for (let i = 0; i < o.length; i++) o[i] = (a[i] * j + b[i] * k) >> 8; this.last = o; }
    } else if (this.n <= hold) this.from = 0;
    return { frame: this.last, sound: null };
  }
  close() { clearInterval(this.timer); this.reset(); }
}
module.exports = { Slides, turn, render };
