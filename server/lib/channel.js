'use strict';
// One channel: its own videos or pictures, camera, text and stream.
const fs = require('fs'), path = require('path');
const { Playlist } = require('./playlist'), { Slides } = require('./slides'), { Camera } = require('./camera'), { Graphics, thumb } = require('./graphics'), { Mixer } = require('./mixer'), { Clips } = require('./clips');

class Channel {
  constructor({ cfg, server, scores, save, videoDir, dataDir, tmp, W, H, fps, encoder, sources }) {
    Object.assign(this, { cfg, server, scores, save, W, H, fps, id: cfg.id, viewers: new Map(), preview: !!sources });
    this.image = path.join(dataDir, 'off-air-' + cfg.id); this.dir = path.join(tmp, cfg.id); fs.mkdirSync(this.dir, { recursive: true });
    this.graphics = new Graphics(W, H);
    if (sources) this.clips = new Clips({ cfg, sources, w: W, h: H, fps, graphics: this.graphics });
    else { this.videoDir = path.join(videoDir, cfg.folder); fs.mkdirSync(this.videoDir, { recursive: true }); this.playlist = new Playlist({ dir: this.videoDir, cfg, save, w: W, h: H, fps, graphics: this.graphics }); this.slides = new Slides({ cfg, w: W, h: H, fps }); }
    this.mixer = new Mixer({ W, H, fps, main: this.main, graphics: this.graphics, cfg, dir: this.dir, encoder });
    this.drawMessages(); this.drawScores(); this.ready = this.drawOff(); this.useCamera(cfg.camera);
  }
  get main() { return this.clips || (this.cfg.plays === 'pictures' ? this.slides : this.playlist); }
  get camera() { return this.mixer.camera; }
  get onCamera() { return this.mixer.mix > 0 || !!this.mixer.fade; }
  async drawOff() { this.mixer.off = await this.graphics.offAir({ look: this.cfg.offLook, text: this.cfg.offText, image: this.image }); }
  drawMessages() { this.graphics.setMessages(this.cfg.messages.filter((m) => m.on).map((m) => m.text)); }
  drawScores() { if (this.scores) this.graphics.setScores(this.scores.groups(this.cfg)); }
  useCamera(id) {
    if (this.camera) this.camera.stop(); this.mixer.camera = null;
    const c = this.server.cameras.find((x) => x.id === id); this.cfg.camera = c ? id : null;
    if (c) this.mixer.camera = new Camera({ link: c.link, name: c.name, w: this.W, h: this.H, fps: this.fps });
  }
  setPlays(kind) { this.cfg.plays = kind; this.mixer.setMain(this.main); }
  // wait for something to play, then go on air
  async goOnAir(back) {
    await this.ready; for (let i = 0; i < 40 && !this.main.playable.length; i++) await new Promise((r) => setTimeout(r, 250));
    if (this.closed || !this.main.playable.length || this.mixer.status !== 'off') return;
    this.mixer.start(); if (back && back.name && this.main === this.playlist) { if (back.wait) this.playlist.playAfter(back.name); else this.playlist.play(back.name, back.at); }
  }
  get showing() { const m = this.mixer; return m.mix >= 1 || m.fade && m.fade.end === 1 ? 'camera' : this.cfg.plays; }
  // What the guide shows: now and the next few hours, worked out from the running order.
  guide(now = Date.now(), hours = 5) {
    const m = this.mixer, base = { id: this.id, name: this.cfg.name, status: m.status }, whole = (kind, title) => ({ ...base, items: [{ kind, title }] });
    if (m.status === 'off') return whole('off', 'Off air');
    if (m.status === 'paused') return whole('off', this.cfg.offText || 'Paused');
    if (this.clips) { const c = this.clips.about; return { ...base, items: [{ kind: 'preview', title: this.cfg.clips.title || 'Clips from every channel', now: c ? c.channel ? `${c.title} on ${c.channel}` : c.title : '' }] }; }
    if (this.showing === 'camera') return whole('camera', this.camera ? this.camera.name : 'Live camera');
    if (this.showing === 'pictures') return whole('pictures', this.cfg.pictures.title || 'Pictures');
    const p = this.playlist, items = p.schedule(now, now + hours * 3600e3).map((x) => ({ kind: x.kind, title: (x.kind === 'next' ? 'Up next: ' : '') + p.title(x.name), about: p.about(x.name) || undefined, start: x.start, end: x.end }));
    if (!items.length) return whole('off', 'Nothing to play yet');
    return { ...base, items };
  }
  async thumb() {
    if (this.pic && Date.now() - this.picAt < 5000) return this.pic; const b = this.mixer.preview('program'); if (!b) return null;
    this.picAt = Date.now(); return this.pic = await thumb(b);
  }
  watching() { const t = Date.now(); for (const [k, v] of this.viewers) if (t - v > 12000) this.viewers.delete(k); return this.viewers.size; }
  resume() { return this.clips ? { on: true } : { on: this.mixer.status !== 'off', name: this.playlist.cur, wait: !!this.playlist.wait, at: this.playlist.wait ? 0 : Math.max(0, this.playlist.played / this.fps) }; }
  close() { this.closed = true; this.mixer.close(); for (const m of [this.clips, this.playlist, this.slides]) if (m) m.close(); fs.rmSync(this.dir, { recursive: true, force: true }); }
}
module.exports = { Channel };
