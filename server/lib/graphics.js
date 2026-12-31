'use strict';
// Draws everything that sits on the picture: scrolling message, scores, the LIVE tag and the off-air card.
const fs = require('fs'), { Canvas, widthOf } = require('./canvas');
const text = (size) => ({ size, family: 'Text' }), head = (size) => ({ size, family: 'Head' });
const even = (n) => Math.round(n / 2) * 2;

function toYuv(canvas) {
  const w = canvas.width, h = canvas.height, d = canvas.read(); canvas.free();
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

// The tag in front of every game: [background, words]
const SPORT = { NFL: ['#2b63d6', '#fff'], NHL: ['#f4f5f6', '#14202e'], MLS: ['#1d7a45', '#fff'], Lacrosse: ['#b4521a', '#fff'] };
class Graphics {
  constructor(W, H) { this.W = W; this.H = H; this.u = W / 100; this.barM = even(5.6 * this.u); this.barT = even(5.8 * this.u); this.msg = this.tick = null; this.tags = {}; this.ran = 0; this.label = this.box('Scores', '#1f5fae', this.barT, 3.3, 3.4, 1.8); }
  box(words, bg, h, size, padL, padR, dot) {
    const u = this.u, f = head(size * u), d = dot ? 2.2 * u : 0, c = new Canvas(even(widthOf(words, f) + (padL + padR) * u + d), h);
    c.rect(bg, 0, 0, c.width, h); if (dot) c.dot(dot, (padL + 0.7) * u, h / 2, 0.7 * u);
    c.text(words, padL * u + d, h / 2 + 0.1 * u, f, '#fff', { middle: true }); return toYuv(c);
  }
  tag(text) { return this.tags[text] ||= this.box(text, '#0b0d10', even(4.2 * this.u), 2.7, 1.2, 1.2, '#ff4b3e'); }
  setMessages(list) {
    list = list.map((t) => t.trim()).filter(Boolean); if (!list.length) { this.msg = null; return; }
    const u = this.u, f = text(3 * u);
    const at = []; let one = 0; for (const t of list) { at.push(one); one += widthOf(t, f) + 8 * u; } one = even(one);
    const w = Math.min(30000, one * Math.max(1, Math.ceil(this.W / one))), c = new Canvas(w, this.barM); c.rect('#f4f5f6', 0, 0, w, this.barM);
    for (let p = 0; p < w; p += one) list.forEach((t, i) => c.text(t, p + at[i] + 3 * u, this.barM / 2, f, '#14171b', { middle: true }));
    this.msg = toYuv(c);
  }
  // groups: [{ name, games: [{ away, home, when }] }]
  setScores(groups) {
    const key = JSON.stringify(groups); if (key === this.key) return; this.key = key;
    const u = this.u, h = this.barT, f = text(2.8 * u), hf = head(2.8 * u), bits = [];
    const add = (words, color, font, pad) => bits.push({ words, color, font, w: widthOf(words, font), pad });
    for (const g of groups) {
      if (!g.games.length) continue;
      for (const m of g.games) { add(g.name, 'tag', hf, 2.1); add(m.away, '#fff', f, 0.9); add(m.home, '#fff', f, 0.9); add(m.when, '#ffc857', f, 0); bits.push({ line: true, w: 0, pad: 1.4 }); }
    }
    if (!bits.length) { this.tick = null; return; }
    const lead = (b) => b.line ? 2.2 * u : b.color === 'tag' ? 1.8 * u : 0;
    const one = even(bits.reduce((a, b) => a + lead(b) + b.w + b.pad * u, 0) + 2 * u);
    const w = one > 30000 ? 30000 : one * Math.max(1, Math.ceil(this.W / one)), c = new Canvas(w, h); c.rect('#14202e', 0, 0, w, h);
    for (let p = 0; p < w; p += one) {
      let q = p + 2 * u;
      for (const b of bits) {
        q += lead(b);
        if (b.line) { c.rect('#46566a', q, h * 0.2, Math.max(2, 0.12 * u), h * 0.6); }
        else if (b.color === 'tag') { const [bg, ink] = SPORT[b.words] || SPORT.NHL; c.rect(bg, q - 0.9 * u, h * 0.2, b.w + 1.8 * u, h * 0.6); c.text(b.words, q, h / 2 + 0.1 * u, b.font, ink, { middle: true }); }
        else c.text(b.words, q, h / 2, b.font, b.color, { middle: true });
        q += b.w + b.pad * u;
      }
    }
    this.tick = toYuv(c);
  }
  draw(frame, t, { message, ticker, tag, speed, tickerSpeed }) {
    const { W, H } = this; let y = H;
    const step = (px, s) => (Math.floor(t * px / 2) * 2) % s.w;
    if (ticker && this.tick) { this.ran += this.W / 1280 * (tickerSpeed || 4); y -= this.barT; const L = this.label.w; blit(frame, W, H, this.tick, L, y, W - L, Math.floor(this.ran / 2) * 2 % this.tick.w); blit(frame, W, H, this.label, 0, y, L, 0); }
    if (message && this.msg) { y -= this.barM; blit(frame, W, H, this.msg, 0, y, W, step(this.W / 1280 * ({ Slow: 2, Normal: 4, Fast: 7 }[speed] || 4), this.msg)); }
    if (tag) { const s = this.tag(tag); blit(frame, W, H, s, even(W - s.w - 3.4 * this.u), even(3.2 * this.u), s.w, 0); }
  }
  // Between videos: a picture from the next one, its name and when it starts.
  upNext({ pic, title, at }) {
    const { W, H, u } = this, c = new Canvas(W, H), L = 5 * u, wide = 78 * u, f = text(6.4 * u); c.rect('#14202e', 0, 0, W, H);
    if (pic) c.pixels(pic); c.fade('rgba(8,10,13,0.15)', 'rgba(8,10,13,0.88)', H * 0.1, H * 0.85);
    // up to two lines, then cut short
    const lines = ['']; for (const w of title.split(/\s+/)) { const l = lines.at(-1), t = l ? l + ' ' + w : w; if (!l || widthOf(t, f) <= wide) lines[lines.length - 1] = t; else lines.push(w); }
    if (lines.length > 2) { lines.length = 2; lines[1] += '…'; } const base = H - 17.5 * u;
    lines.forEach((l, i) => c.text(l, L, base - (lines.length - 1 - i) * 7 * u, f, '#fff', { max: W - 2 * L }));
    c.text('Up next', L, base - (lines.length - 1) * 7 * u - 7 * u, head(3.6 * u), '#ffc857');
    c.text('Starts at ' + new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), L, base + 4.4 * u, text(2.8 * u), '#e6e9ec');
    const s = toYuv(c); return Buffer.concat([s.y, s.u, s.v]);
  }
  // The preview channel: which channel, which video, and when all of it is on. Laid over the clip, fading into it.
  // Large is two lines at the bottom. Top and bottom are one thin line, as wide as the picture: side is the black beside it.
  clip({ channel, title, when, only, place, side = 0 }) {
    if (place === 'top' || place === 'bottom') return this.line({ channel, title, when, only, place, side });
    const { W, H, u } = this, h = Math.round(H * 0.25) * 2, c = new Canvas(W, h), base = h - 5 * u; c.fade('rgba(8,10,13,0)', 'rgba(8,10,13,0.86)', 0, h * 0.8);
    const hf = head(2.7 * u), tf = text(5.2 * u), wf = text(2.5 * u), right = when ? widthOf(when, wf) : 0, room = W - 10 * u - (right ? right + 4 * u : 0), tag = Math.min(widthOf(channel, hf), W * 0.6), top = base - 9.6 * u;
    c.rect('#0d5c63', 5 * u, top, tag + 2.2 * u, 3.8 * u); c.text(channel, 6.1 * u, top + 2 * u, hf, '#fff', { middle: true, max: tag });
    if (only) { const x = 5 * u + tag + 3 * u, w = widthOf(only, hf); c.rect('#ffc857', x, top, w + 2.2 * u, 3.8 * u); c.text(only, x + 1.1 * u, top + 2 * u, hf, '#14171b', { middle: true }); }
    let t = title; if (widthOf(t, tf) > room * 1.15) { while (t.length > 4 && widthOf(t + '…', tf) > room * 1.1) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
    c.text(t, 5 * u, base, tf, '#fff', { max: room }); if (when) c.text(when, W - 5 * u - right, base, wf, '#ffc857');
    return this.glass(c);
  }
  line({ channel, title, when, only, place, side }) {
    const { W, u } = this, h = even(9 * u), top = place === 'top', c = new Canvas(W, h), mid = top ? 3.25 * u : h - 3.25 * u, dark = 'rgba(8,10,13,0.86)', none = 'rgba(8,10,13,0)';
    if (top) c.fade(dark, none, h * 0.35, h); else c.fade(none, dark, 0, h * 0.65);
    const hf = head(2.4 * u), tf = text(2.9 * u), wf = text(2.1 * u), R = W - side - 1.6 * u, right = when ? widthOf(when, wf) : 0; let x = side + 1.6 * u;
    const tag = (words, bg, ink) => { const w = Math.min(widthOf(words, hf), W * 0.3); c.rect(bg, x, mid - 1.75 * u, w + 2.2 * u, 3.5 * u); c.text(words, x + 1.1 * u, mid + 0.1 * u, hf, ink, { middle: true, max: w }); x += w + 2.2 * u; };
    tag(channel, '#0d5c63', '#fff'); if (only) { x += 0.8 * u; tag(only, '#ffc857', '#14171b'); } x += 1.4 * u;
    const room = R - x - (right ? right + 2.5 * u : 0); let t = title; if (widthOf(t, tf) > room) { while (t.length > 4 && widthOf(t + '…', tf) > room) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
    c.text(t, x, mid, tf, '#fff', { middle: true, max: room }); if (when) c.text(when, R - right, mid, wf, '#ffc857', { middle: true });
    return { ...this.glass(c), top };
  }
  // A see-through picture, ready to lay over a frame
  glass(c) {
    const W = c.width, h = c.height;
    const d = c.read(), cw = W / 2, y = new Uint8Array(W * h), ky = new Uint16Array(W * h), uv = [new Uint8Array(cw * h / 2), new Uint8Array(cw * h / 2)], kc = new Uint16Array(cw * h / 2); c.free();
    for (let j = 0, i = 0; j < h; j++) for (let x = 0; x < W; x++, i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], a = d[i * 4 + 3] / 255; ky[i] = 256 - a * 256; y[i] = (16 + 0.1826 * r + 0.6142 * g + 0.0620 * b) * a + 0.5;
      if (!(j & 1) && !(x & 1)) { const k = (j >> 1) * cw + (x >> 1); kc[k] = 256 - a * 256; uv[0][k] = (128 - 0.1006 * r - 0.3386 * g + 0.4392 * b) * a + 0.5; uv[1][k] = (128 + 0.4392 * r - 0.3989 * g - 0.0403 * b) * a + 0.5; }
    }
    return { h, y, ky, uv, kc };
  }
  bars(cfg) { return (cfg.tickerOn && this.tick ? this.barT : 0) + (cfg.messageOn && this.msg ? this.barM : 0); }   // how much of the bottom the ticker and message take
  side(lift) { const { W, H } = this; return lift ? (W - Math.round(W * (H - lift) / H / 4) * 4) / 2 : 0; }                  // and the black it leaves on each side
  // The whole picture, a little smaller, so it ends where the ticker and message begin
  raise(f, lift) {
    if (!lift || !f) return f; const { W, H } = this, h = H - lift, w = Math.round(W * h / H / 4) * 4, S = W * H, o = Buffer.allocUnsafe(S * 1.5); o.fill(16, 0, S); o.fill(128, S);
    const one = (base, sw, sh, dw, dh, x0) => {
      const xs = new Uint16Array(dw), xk = new Uint16Array(dw), at = (i, d, s) => Math.max(0, Math.min(s - 1.001, (i + 0.5) * s / d - 0.5)); for (let x = 0; x < dw; x++) { const p = at(x, dw, sw); xs[x] = p; xk[x] = (p - xs[x]) * 128; }
      for (let y = 0; y < dh; y++) { const p = at(y, dh, sh), r = p | 0, k = (p - r) * 128 | 0, j = 128 - k, a = base + r * sw, b = a + sw, to = base + y * sw + x0; for (let x = 0; x < dw; x++) { const i = xs[x], q = xk[x], n = 128 - q; o[to + x] = (f[a + i] * n + f[a + i + 1] * q) * j + (f[b + i] * n + f[b + i + 1] * q) * k + 8192 >> 14; } }
    };
    one(0, W, H, w, h, (W - w) / 2); for (let p = 0; p < 2; p++) one(S + p * S / 4, W / 2, H / 2, w / 2, h / 2, (W - w) / 4); return o;
  }
  lay(frame, o, lift = 0) {
    const { W } = this, S = W * this.H, H = o.top ? o.h : this.H - lift, from = W * (H - o.h); for (let i = 0, n = o.y.length; i < n; i++) frame[from + i] = o.y[i] + (frame[from + i] * o.ky[i] >> 8);
    for (let p = 0; p < 2; p++) { const s = o.uv[p], b = S + p * S / 4 + H * W / 4 - s.length; for (let i = 0, n = s.length; i < n; i++) frame[b + i] = s[i] + (frame[b + i] * o.kc[i] >> 8); }
  }
  lineup(rows, pw, ph) {
    const { W, H, u } = this, L = 5 * u, R = W - 5 * u, top = even(13.2 * u), step = 10.6 * u, c = new Canvas(W, H); c.rect('#0d5c63', 0, 0, W, H); c.text('Coming up', L, 9.6 * u, text(5.4 * u), '#fff'); c.logo(R, 4.96 * u, 5.8 * u); const s = toYuv(c);
    const list = new Canvas(W, even(rows.length * step + 1.5 * u)), big = text(3 * u), small = text(1.8 * u); list.rect('#0d5c63', 0, 0, W, list.height);
    rows.forEach((r, i) => {
      const y = i * step, x = L + pw + 2 * u, side = Math.max(widthOf(r.a, big), widthOf(r.b, small)), py = y + (step - ph) / 2; list.rect('#3f8389', L, y, R - L, Math.max(1, 0.1 * u));
      if (r.pic) list.stamp(r.pic, L, py, pw, ph); else list.rect('#0a474d', L, py, pw, ph);
      const room = R - x - side - 3 * u, m = r.then ? 0 : 1.2 * u; list.text(r.name, x, y + 3 * u + m, small, '#cfe6e8', { max: room }); list.text(r.title, x, y + 6.3 * u + m, big, '#fff', { max: room }); if (r.then) list.text(r.then, x, y + 9 * u, small, '#cfe6e8', { max: R - x });
      list.text(r.a, R - widthOf(r.a, big), y + 4.4 * u + m, big, '#ffd98a'); list.text(r.b, R - widthOf(r.b, small), y + 6.8 * u + m, small, '#cfe6e8');
    });
    return { back: Buffer.concat([s.y, s.u, s.v]), list: toYuv(list), top };
  }
  // If there are more channels than fit, the list keeps rolling the same way, and the first one follows the last.
  roll({ back, list, top }, at, lift = 0) {
    const { W, H } = this, out = Buffer.from(back), view = Math.min(list.h, H - lift - top), S = W * H, copy = (from, rows, to) => { list.y.copy(out, to * W, from * W, (from + rows) * W); for (let p = 0; p < 2; p++) (p ? list.v : list.u).copy(out, S + p * S / 4 + to * W / 4, from * W / 4, (from + rows) * W / 4); };
    let from = list.h > view ? even(Math.max(0, at - 3) * 3.6 * this.u) % list.h : 0; for (let done = 0; done < view;) { const k = Math.min(view - done, list.h - from); copy(from, k, top + done); done += k; from = 0; }
    return out;
  }
  async offAir({ look, text: words, image }) {
    const { W, H, u } = this, c = new Canvas(W, H); words = (words || '').trim(); c.rect('#0b0d10', 0, 0, W, H);
    let bars = true;
    if (look === 'image' && fs.existsSync(image)) { try { c.cover(fs.readFileSync(image)); bars = false; } catch { console.error('The off-air image could not be opened.'); } }
    if (bars) ['#b9bcbf', '#b9b43c', '#3fb0b5', '#43a84b', '#a94ba6', '#b23b34', '#3546a6'].forEach((k, i) => c.rect(k, Math.floor(i * W / 7), 0, Math.ceil(W / 7), words ? H - 9 * u : H));
    if (words) { c.rect('#0b0d10', 0, H - 9 * u, W, 9 * u); c.text(words, 3.4 * u, H - 4.5 * u, text(3.6 * u), '#fff', { middle: true, max: W - 6.8 * u }); }
    const s = toYuv(c); return Buffer.concat([s.y, s.u, s.v]);
  }
}
// A small JPEG from the raw 320x180 picture the mixer gives the control room.
function thumb(b) {
  const W = 320, H = 180, c = new Canvas(W, H), d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0, k = 0; y < H; y++) for (let i = 0; i < W; i++, k += 4) { const q = (y >> 1) * W / 2 + (i >> 1), Y = 1.164 * (b[y * W + i] - 16), U = b[W * H + q] - 128, V = b[W * H * 1.25 + q] - 128; d[k] = Y + 1.793 * V; d[k + 1] = Y - 0.213 * U - 0.533 * V; d[k + 2] = Y + 2.112 * U; d[k + 3] = 255; }
  c.pixels(d); const j = c.jpeg(80); c.free(); return j;
}
module.exports = { Graphics, thumb };
