'use strict';
// Draws everything that sits on the picture: scrolling message, scores, the LIVE tag and the off-air card.
const path = require('path'), fs = require('fs');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const font = (pkg, w, as) => GlobalFonts.registerFromPath(path.join(path.dirname(require.resolve(pkg + '/package.json')), 'files', `${pkg.split('/')[1]}-latin-${w}-normal.woff2`), as);
font('@fontsource/barlow', 600, 'HC Text'); font('@fontsource/barlow-condensed', 700, 'HC Head');
const TEXT = '"HC Text", "Helvetica Neue", Arial, "Apple Color Emoji", sans-serif', HEAD = '"HC Head", "HC Text", Arial, sans-serif';
const even = (n) => Math.round(n / 2) * 2;

function toYuv(canvas) {
  const w = canvas.width, h = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const cw = w / 2, y = Buffer.allocUnsafe(w * h), u = Buffer.allocUnsafe(cw * h / 2), v = Buffer.allocUnsafe(cw * h / 2);
  for (let j = 0, i = 0; j < h; j++) for (let x = 0; x < w; x++, i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    y[i] = 16 + 0.1826 * r + 0.6142 * g + 0.0620 * b + 0.5;
    if (!(j & 1) && !(x & 1)) { const k = (j >> 1) * cw + (x >> 1); u[k] = 128.5 - 0.1006 * r - 0.3386 * g + 0.4392 * b; v[k] = 128.5 + 0.4392 * r - 0.3989 * g - 0.0403 * b; }
  }
  return { w, h, y, u, v };
}
// Copy part of a strip (wrapping round) onto a full frame.
function blit(frame, W, H, s, X, Y, w, off) {
  const plane = (src, sw, sh, base, stride, x, y, ww, o) => {
    for (let j = 0; j < sh; j++) {
      let done = 0, from = o, to = base + (y + j) * stride + x;
      while (done < ww) { const n = Math.min(sw - from, ww - done); src.copy(frame, to + done, j * sw + from, j * sw + from + n); done += n; from = 0; }
    }
  };
  const S = W * H, C = S / 4;
  plane(s.y, s.w, s.h, 0, W, X, Y, w, off);
  plane(s.u, s.w / 2, s.h / 2, S, W / 2, X / 2, Y / 2, w / 2, off / 2);
  plane(s.v, s.w / 2, s.h / 2, S + C, W / 2, X / 2, Y / 2, w / 2, off / 2);
}
const measure = createCanvas(8, 8).getContext('2d');

class Graphics {
  constructor(W, H) { this.W = W; this.H = H; this.u = W / 100; this.barM = even(5.6 * this.u); this.barT = even(5.8 * this.u); this.msg = this.tick = null; this.tags = {}; this.label = this.box('Scores', '#1f5fae', this.barT, 3.3, 3.4, 1.8); }
  box(text, bg, h, size, padL, padR, dot) {
    const u = this.u, f = `${size * u}px ${HEAD}`; measure.font = f;
    const d = dot ? 2.2 * u : 0, c = createCanvas(even(measure.measureText(text).width + (padL + padR) * u + d), h), x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, c.width, h);
    if (dot) { x.fillStyle = dot; x.beginPath(); x.arc((padL + 0.7) * u, h / 2, 0.7 * u, 0, 7); x.fill(); }
    x.fillStyle = '#fff'; x.font = f; x.textBaseline = 'middle'; x.fillText(text, padL * u + d, h / 2 + 0.1 * u);
    return toYuv(c);
  }
  tag(text) { return this.tags[text] ||= this.box(text, '#0b0d10', even(4.2 * this.u), 2.7, 1.2, 1.2, text === 'PAUSED' ? '#ffc857' : '#ff4b3e'); }
  setMessages(list) {
    list = list.map((t) => t.trim()).filter(Boolean); if (!list.length) { this.msg = null; return; }
    const u = this.u, f = `${3 * u}px ${TEXT}`; measure.font = f;
    const at = []; let one = 0; for (const t of list) { at.push(one); one += measure.measureText(t).width + 8 * u; } one = even(one);
    const w = Math.min(30000, one * Math.max(1, Math.ceil(this.W / one))), c = createCanvas(w, this.barM), x = c.getContext('2d');
    x.fillStyle = '#f4f5f6'; x.fillRect(0, 0, w, this.barM); x.fillStyle = '#14171b'; x.font = f; x.textBaseline = 'middle';
    for (let p = 0; p < w; p += one) list.forEach((t, i) => x.fillText(t, p + at[i] + 3 * u, this.barM / 2));
    this.msg = toYuv(c);
  }
  // groups: [{ name, games: [{ away, home, when }] }]
  setScores(groups) {
    const key = JSON.stringify(groups); if (key === this.key) return; this.key = key;
    const u = this.u, h = this.barT, f = `${2.8 * u}px ${TEXT}`, hf = `${2.8 * u}px ${HEAD}`, bits = [];
    const add = (text, color, font_, pad) => { measure.font = font_; bits.push({ text, color, font: font_, w: measure.measureText(text).width, pad }); };
    for (const g of groups) {
      if (!g.games.length) continue;
      add(g.name, 'tag', hf, 2.2);
      for (const m of g.games) { add(m.away, '#fff', f, 0.9); add(m.home, '#fff', f, 0.9); add(m.when, '#ffc857', f, 0); bits.push({ line: true, w: 0, pad: 2.2 }); }
    }
    if (!bits.length) { this.tick = null; return; }
    const lead = (b) => b.line ? 2.2 * u : b.color === 'tag' ? 1.8 * u : 0;
    const one = even(bits.reduce((a, b) => a + lead(b) + b.w + b.pad * u, 0) + 2 * u);
    const w = one > 30000 ? 30000 : one * Math.max(1, Math.ceil(this.W / one)), c = createCanvas(w, h), x = c.getContext('2d');
    x.fillStyle = '#14202e'; x.fillRect(0, 0, w, h); x.textBaseline = 'middle';
    for (let p = 0; p < w; p += one) {
      let q = p + 2 * u;
      for (const b of bits) {
        q += lead(b);
        if (b.line) { x.fillStyle = '#46566a'; x.fillRect(q, h * 0.2, Math.max(2, 0.12 * u), h * 0.6); }
        else if (b.color === 'tag') { x.fillStyle = '#f4f5f6'; x.fillRect(q - 0.9 * u, h * 0.2, b.w + 1.8 * u, h * 0.6); x.fillStyle = '#14202e'; x.font = b.font; x.fillText(b.text, q, h / 2 + 0.1 * u); }
        else { x.fillStyle = b.color; x.font = b.font; x.fillText(b.text, q, h / 2); }
        q += b.w + b.pad * u;
      }
    }
    this.tick = toYuv(c);
  }
  draw(frame, t, { message, ticker, tag, speed }) {
    const { W, H } = this; let y = H;
    const step = (px, s) => (Math.floor(t * px / 2) * 2) % s.w;
    if (ticker && this.tick) { y -= this.barT; const L = this.label.w; blit(frame, W, H, this.tick, L, y, W - L, step(even(this.W / 320), this.tick)); blit(frame, W, H, this.label, 0, y, L, 0); }
    if (message && this.msg) { y -= this.barM; blit(frame, W, H, this.msg, 0, y, W, step(this.W / 1280 * ({ Slow: 2, Normal: 4, Fast: 7 }[speed] || 4), this.msg)); }
    if (tag) { const s = this.tag(tag); blit(frame, W, H, s, even(W - s.w - 3.4 * this.u), even(3.2 * this.u), s.w, 0); }
  }
  // Between videos: a picture from the next one, its name and when it starts.
  upNext({ pic, title, at }) {
    const { W, H, u } = this, c = createCanvas(W, H), x = c.getContext('2d'), L = 5 * u, wide = 78 * u; x.fillStyle = '#14202e'; x.fillRect(0, 0, W, H);
    if (pic) { const d = x.createImageData(W, H); d.data.set(pic); x.putImageData(d, 0, 0); }
    const g = x.createLinearGradient(0, H * 0.1, 0, H * 0.85); g.addColorStop(0, 'rgba(8,10,13,.15)'); g.addColorStop(1, 'rgba(8,10,13,.88)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
    // up to two lines, then cut short
    x.font = `${6.4 * u}px ${TEXT}`; const lines = ['']; for (const w of title.split(/\s+/)) { const l = lines.at(-1), t = l ? l + ' ' + w : w; if (!l || x.measureText(t).width <= wide) lines[lines.length - 1] = t; else lines.push(w); }
    if (lines.length > 2) { lines.length = 2; lines[1] += '…'; } x.textBaseline = 'alphabetic'; x.fillStyle = '#fff'; const base = H - 17.5 * u;
    lines.forEach((l, i) => x.fillText(l, L, base - (lines.length - 1 - i) * 7 * u - 0, W - 2 * L));
    x.fillStyle = '#ffc857'; x.font = `${3.6 * u}px ${HEAD}`; x.fillText('Up next', L, base - (lines.length - 1) * 7 * u - 7 * u);
    x.fillStyle = '#e6e9ec'; x.font = `${2.8 * u}px ${TEXT}`; x.fillText('Starts at ' + new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), L, base + 4.4 * u);
    const s = toYuv(c); return Buffer.concat([s.y, s.u, s.v]);
  }
  async offAir({ look, text, image }) {
    const { W, H, u } = this, c = createCanvas(W, H), x = c.getContext('2d'); text = (text || '').trim();
    x.fillStyle = '#0b0d10'; x.fillRect(0, 0, W, H);
    let bars = true;
    if (look === 'image' && fs.existsSync(image)) {
      try { const im = await loadImage(image), s = Math.max(W / im.width, H / im.height); x.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s); bars = false; }
      catch { console.error('The off-air image could not be opened.'); }
    }
    if (bars) ['#b9bcbf', '#b9b43c', '#3fb0b5', '#43a84b', '#a94ba6', '#b23b34', '#3546a6'].forEach((k, i) => { x.fillStyle = k; x.fillRect(Math.floor(i * W / 7), 0, Math.ceil(W / 7), text ? H - 9 * u : H); });
    if (text) { x.fillStyle = '#0b0d10'; x.fillRect(0, H - 9 * u, W, 9 * u); x.fillStyle = '#fff'; x.font = `${3.6 * u}px ${TEXT}`; x.textBaseline = 'middle'; x.fillText(text, 3.4 * u, H - 4.5 * u, W - 6.8 * u); }
    const s = toYuv(c); return Buffer.concat([s.y, s.u, s.v]);
  }
}
// A small JPEG from the raw 320x180 picture the mixer gives the control room.
function thumb(b) {
  const W = 320, H = 180, c = createCanvas(W, H), x = c.getContext('2d'), im = x.createImageData(W, H), d = im.data;
  for (let y = 0, k = 0; y < H; y++) for (let i = 0; i < W; i++, k += 4) { const q = (y >> 1) * W / 2 + (i >> 1), Y = 1.164 * (b[y * W + i] - 16), U = b[W * H + q] - 128, V = b[W * H * 1.25 + q] - 128; d[k] = Y + 1.793 * V; d[k + 1] = Y - 0.213 * U - 0.533 * V; d[k + 2] = Y + 2.112 * U; d[k + 3] = 255; }
  x.putImageData(im, 0, 0); return c.encode('jpeg', 80);
}
module.exports = { Graphics, thumb };
