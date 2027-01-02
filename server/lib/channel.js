'use strict';
// One channel: its own videos or pictures, camera, text and stream.
const fs = require('fs'), path = require('path');
const { spawn } = require('child_process'), { FFMPEG } = require('./decoder'), { Playlist, BACK } = require('./playlist'), { Slides } = require('./slides'), { Camera } = require('./camera'), { Graphics, thumb } = require('./graphics'), { Mixer } = require('./mixer'), { Clips } = require('./clips'), { Peek } = require('./peek');

// One small picture out of a video, for the guide while its channel rests. Two at a time.
let busy = 0; const line = [];
async function grab(file, at) {
  if (busy >= 2) await new Promise((r) => line.push(r)); busy++;
  try { return await new Promise((ok) => { const o = [], p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', Math.max(0, at).toFixed(2), '-i', file, '-map', '0:v:0', '-vf', 'scale=320:180:force_original_aspect_ratio=decrease:out_color_matrix=bt709:out_range=tv,pad=320:180:-1:-1:black,setsar=1,format=yuv420p', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }); p.stdout.on('data', (b) => o.push(b)); p.on('error', () => ok(null)); p.on('close', () => { const b = Buffer.concat(o); ok(b.length === 86400 ? b : null); }); }); }
  finally { busy--; const n = line.shift(); if (n) n(); }
}
const LINGER = +process.env.LINGER || 20000, AWAKE = process.env.AWAKE === '1';                 // how long a channel keeps going after the last viewer

class Channel {
  constructor({ cfg, server, scores, save, videoDir, dataDir, tmp, W, H, fps, encoder, sources, onWake, ads }) {
    Object.assign(this, { cfg, server, scores, save, W, H, fps, encoder, id: cfg.id, viewers: new Map(), preview: !!sources, asleep: true, touched: 0, looked: 0, since: performance.now(), onWake });
    this.image = path.join(dataDir, 'off-air-' + cfg.id); this.dir = path.join(tmp, cfg.id); fs.mkdirSync(this.dir, { recursive: true });
    this.graphics = new Graphics(W, H);
    if (sources) this.clips = new Clips({ cfg, sources, w: W, h: H, fps, graphics: this.graphics });
    else { this.videoDir = path.join(videoDir, cfg.folder); fs.mkdirSync(this.videoDir, { recursive: true }); this.playlist = new Playlist({ dir: this.videoDir, cfg, save, w: W, h: H, fps, graphics: this.graphics }); this.playlist.ads = ads; this.slides = new Slides({ cfg, w: W, h: H, fps }); }
    this.mixer = new Mixer({ W, H, fps, main: this.main, graphics: this.graphics, cfg, dir: this.dir, encoder });
    this.drawMessages(); this.drawScores(); this.ready = this.drawOff(); if (this.playlist) this.playlist.asleep = true; this.useCamera(cfg.camera); this.timer = setInterval(() => this.mind(), 500); if (AWAKE) this.touch();
  }
  // Making pictures is the heavy work, so it is done only while someone watches, here or in the control room, or while a camera is on.
  touch(look) { if (!look) { this.touched = Date.now(); this.mixer.stream(true); } if (!this.asleep || this.closed || this.spatial) return; this.mind(); this.asleep = false; let back = BACK; if (this.playlist) { back = this.playlist.unrest(); if (this.mixer.status !== 'live' || this.main !== this.playlist) back = BACK; } this.useCamera(this.cfg.camera); this.mixer.wake(back, look); if (this.onWake) this.onWake(); }
  mind() {
    const t = performance.now(), n = Math.floor((t - this.since) * this.fps / 1000), live = this.mixer.status === 'live', list = this.main === this.playlist;
    if (this.asleep) { this.since += n * 1000 / this.fps; if (live) { this.mixer.onAirFrames += n; if (list) { this.playlist.coast(n); if (!this.playlist.canRest) this.touch(); } } return; }
    const seen = Date.now() - this.looked < 3000; if (seen && Date.now() - this.touched >= LINGER && !AWAKE) this.mixer.stream(false);      // the viewers left, the console stays
    this.since = t; if (!this.spatial && (AWAKE || seen || Date.now() - this.touched < LINGER || this.onCamera || live && list && !this.playlist.canRest)) return;
    this.camWas = this.camera ? this.camera.state : ''; this.asleep = true; if (this.playlist) this.playlist.rest(); if (this.clips) this.clips.reset(); if (this.camera) this.camera.stop(); this.mixer.camera = null; this.mixer.sleep();
  }
  get spatial() { return this.cfg.plays === 'spatial'; }   // for Apple Vision Pro only: it plays the original files itself, in step with the clock, so nothing is made here
  get main() { return this.clips || (this.cfg.plays === 'pictures' ? this.slides : this.playlist); }
  get camera() { return this.mixer.camera; }
  get onCamera() { return this.mixer.mix > 0 || !!this.mixer.fade; }
  async drawOff() { this.mixer.off = await this.graphics.offAir({ look: this.cfg.offLook, text: this.cfg.offText, image: this.image }); }
  // If one can't be drawn, what was there stays, and the channel plays on
  drawMessages() { try { this.graphics.setMessages(this.cfg.messages.filter((m) => m.on).map((m) => m.text)); } catch (e) { console.error('The message could not be drawn: ' + e.message); } }
  drawScores() { if (this.scores) try { this.graphics.setScores(this.scores.groups(this.cfg)); } catch (e) { this.graphics.key = ''; console.error('The scores could not be drawn: ' + e.message); } }
  useCamera(id) {
    if (this.camera) this.camera.stop(); this.mixer.camera = null;
    const c = this.server.cameras.find((x) => x.id === id); this.cfg.camera = c ? id : null;
    if (c && !this.asleep) this.mixer.camera = new Camera({ link: c.link, name: c.name, w: this.W, h: this.H, fps: this.fps });
  }
  setPlays(kind) { this.cfg.plays = kind; this.mixer.mix = 0; this.mixer.fade = null; const live = this.mixer.status !== 'off'; this.mixer.setMain(this.main); if (this.spatial) { this.useCamera(null); this.mind(); if (live && !this.playlist.cur) this.playlist.play(); } }
  // wait for something to play, then go on air
  async goOnAir(back) {
    const list = this.main === this.playlist ? this.playlist : null, find = list && (back && back.name || this.cfg.order[0]); if (list) list.want = find;
    // Reading a long list takes a while. Starting before the right video is found would put on the wrong one, and then wait for the next start time.
    const found = () => !list || list.read || !(back && back.wait) && find && list.items.some((x) => x.name === find);
    await this.ready; for (let i = 0; i < 240 && !(found() && this.main.playable.length) && !(i > 40 && list && list.read); i++) await new Promise((r) => setTimeout(r, 250));
    if (this.closed || !this.main.playable.length || this.mixer.status !== 'off') return;
    this.mixer.start(); if (back && back.name && this.main === this.playlist) { if (back.wait) this.playlist.playAfter(back.name); else this.playlist.play(back.name, back.at); }
  }
  get showing() { const m = this.mixer; return this.spatial ? 'videos' : m.mix >= 1 || m.fade && m.fade.end === 1 ? 'camera' : this.cfg.plays; }
  // What the guide shows: now and the next few hours, worked out from the running order.
  guide(now = Date.now(), hours = 5) {
    const m = this.mixer, base = { id: this.id, name: this.cfg.name, status: m.status, marked: this.marked || undefined, adult: this.cfg.adult || undefined }, whole = (kind, title) => ({ ...base, items: [{ kind, title }] });
    if (m.status === 'off') return whole('off', 'Off air');
    if (m.status === 'paused') return whole('off', this.cfg.offText || 'Paused');
    if (this.clips) { const c = this.clips.about; return { ...base, items: [{ kind: 'preview', title: this.cfg.clips.title || 'Clips from every channel', now: c ? c.channel ? `${c.title} on ${c.channel}` : c.title : '' }] }; }
    if (this.showing === 'camera') return whole('camera', this.camera ? this.camera.name : 'Live camera');
    if (this.showing === 'pictures') return whole('pictures', this.cfg.pictures.title || 'Pictures');
    const p = this.playlist, items = p.schedule(now, now + hours * 3600e3).map((x) => ({ kind: x.kind, title: (x.kind === 'next' ? 'Up next: ' : '') + p.title(x.name), about: p.about(x.name) || undefined, start: x.start, end: x.end }));
    if (!items.length) return whole('off', 'Nothing to play yet');
    return { ...base, items };
  }
  // What the headset should play this moment, and how far in
  playing(now = Date.now()) {
    const p = this.playlist, [a, b] = this.mixer.status === 'live' ? p.schedule(now, now + 48 * 3600e3, 2) : []; if (!a) return { on: false, now };
    const v = (x) => x && { title: p.title(x.name), about: p.about(x.name), name: x.name, start: x.start, end: x.end };
    return a.kind === 'next' ? { on: true, now, wait: a.end, video: v(b) } : { on: true, now, at: Math.max(0, (now - a.start) / 1000), video: v(a) };
  }
  // The off-air picture as a short video that repeats, so the headset can show it wherever it shows the channel
  offClip() {
    const f = this.mixer.off; if (!f) return Promise.resolve(null); if (this.offOf === f) return this.offMade; this.offOf = f;
    this.offKey = require('crypto').createHash('sha256').update(f).digest('hex').slice(0, 12); const out = path.join(this.dir, `off-${this.offKey}.mp4`);
    return this.offMade = new Promise((ok) => { const p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${this.W}x${this.H}`, '-r', '5', '-i', 'pipe:0', '-vf', 'loop=149:1:0,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709', '-c:v', this.encoder, '-b:v', '1500k', '-g', '5', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'ignore'] }); p.on('error', () => ok(null)); p.on('close', (c) => { if (c) this.offOf = null; ok(c ? null : out); }); p.stdin.on('error', () => {}); p.stdin.end(f); });
  }
  // Small pictures for the control room, as they are made. `of` is program, videos or camera
  look(of) {
    if (this.spatial) { if (of === 'camera') return null; const card = this.card(); if (card) return card; const f = (this.peek ||= new Peek(this)).frame(); return f && { f, w: 640, h: 360, id: this.peek.n + ':' + this.peek.key }; }
    const m = this.mixer, f = of === 'program' ? m.out : of === 'camera' ? m.camera && m.camera.ready && m.camera.last : m.main.last; return f ? { f, w: this.W, h: this.H, id: of === 'program' ? m.t : f.n || f } : null;
  }
  // A small picture and how loud it is, for the console. This never wakes a resting channel: no stream is made and the video chip's encoder is left alone.
  // A channel someone is watching gives the picture it already has. For one that rests, its video is opened small, in step with the clock.
  glimpse(w, h) {
    const m = this.mixer; if (m.status !== 'live') { this.unpeek(); return m.off && { f: m.off, w: this.W, h: this.H, id: m.off, level: 0 }; }
    if (this.clips) { this.looked = Date.now(); this.touch(true); }      // clips can't be peeked at: they are put together as the channel is made
    if (!this.spatial && !this.asleep) { this.unpeek(); m.metered = m.t + 30; return m.out && { f: m.out, w: this.W, h: this.H, id: m.t, level: m.level || 0 }; }
    if (this.clips) return null; if (!this.spatial && this.cfg.plays === 'pictures') { const f = this.slides.last || this.slides.up && this.slides.up.frame; if (!f) this.slides.load(); return f ? { f, w: this.W, h: this.H, id: f, level: 0 } : null; }
    const card = this.card(); if (card) return { ...card, level: 0 }; const p = this.small ||= new Peek(this, { w, h, sound: true }), f = p.frame(); return f && { f, w, h, id: p.n + ':' + p.key, level: p.level };
  }
  unpeek() { if (this.small) { this.small.close(); this.small = null; } if (!this.asleep) return; if (this.playlist && !this.spatial) this.playlist.card = null; }
  // Between its videos a spatial channel shows Up next like the others. Nothing is made for it unless someone looks
  card() { const p = this.playlist; if (this.mixer.status !== 'live' || !p.wait) { p.card = null; return null; } p.drawCard(p.wait.name, p.wait.until, true); const c = p.card; return c && c.frame ? { f: c.frame, w: this.W, h: this.H, id: 'next ' + c.key } : null; }
  async raw() { if (this.mixer.status !== 'live') return this.mixer.off && this.mixer.small(this.mixer.off); const p = this.playlist, card = this.card(); if (card) return this.mixer.small(card.f); const n = p.wait ? p.wait.name : p.cur, i = n && p.items.find((x) => x.name === n); if (!i) return null; if (this.rawAt && Date.now() - this.rawAt < 10000) return this.rawPic; this.rawAt = Date.now(); return this.rawPic = await grab(path.join(p.dir, n), p.wait ? i.seconds / 4 : p.played / this.fps); }
  async thumb() {
    if (this.picFor !== this.mixer.status) { this.pic = null; this.picFor = this.mixer.status; }
    if (this.asleep) {
      if (this.pic && Date.now() - this.picAt < 60000) return this.pic; if (this.clips) { const c = this.clips.used()[0]; return c ? c.thumb() : null; }
      return this.finding ||= (async () => {
        const p = this.playlist, m = this.mixer, n = p.wait ? p.wait.name : p.cur, i = n && p.items.find((x) => x.name === n); let b = null;
        if (m.status !== 'live') b = m.off && m.small(m.off); else if (this.cfg.plays === 'pictures') { const f = this.slides.last || this.slides.up && this.slides.up.frame; b = f && m.small(f); } else if (i) b = await grab(path.join(p.dir, n), p.wait ? i.seconds / 4 : p.played / this.fps);
        if (!b) return this.pic || null; this.picAt = Date.now(); return this.pic = await thumb(b);
      })().finally(() => { this.finding = null; });
    }
    if (this.pic && Date.now() - this.picAt < 5000) return this.pic; const b = this.mixer.preview('program'); if (!b) return null;
    this.picAt = Date.now(); return this.pic = await thumb(b);
  }
  get inside() { this.watching(); let n = 0; for (const k of this.viewers.keys()) if (!k.startsWith('out ')) n++; return n; }     // at home, not from outside
  // Your logo is in the picture itself, so the viewers don't lay theirs over it
  get marked() { const m = this.mixer; return !this.spatial && m.status === 'live' && !!this.graphics.brand && (!!this.clips || this.graphics.always); }
  watching() { const t = Date.now(); for (const [k, v] of this.viewers) if (t - v > 12000) this.viewers.delete(k); return this.viewers.size; }
  resume() { return this.clips ? { on: true } : { on: this.mixer.status !== 'off', name: this.playlist.cur, wait: !!this.playlist.wait, at: this.playlist.wait ? 0 : Math.max(0, this.playlist.played / this.fps) }; }
  close() { this.closed = true; clearInterval(this.timer); this.unpeek(); if (this.peek) this.peek.close(); this.mixer.close(); for (const m of [this.clips, this.playlist, this.slides]) if (m) m.close(); fs.rmSync(this.dir, { recursive: true, force: true }); }
}
module.exports = { Channel };
