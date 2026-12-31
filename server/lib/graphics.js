'use strict';
// Draws everything that sits on the picture: scrolling message, scores, the LIVE tag and the off-air card.
const fs = require('fs'), { Canvas, widthOf, markOf } = require('./canvas');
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

// How many points in a row have nothing on them, up to the end of the line
function gapsOf(k, w) { const g = new Uint16Array(k.length); for (let i = k.length - 1; i >= 0; i--) if (k[i] === 256) g[i] = i % w === w - 1 ? 1 : Math.min(65535, g[i + 1] + 1); return g; }

// The tag in front of every game: [background, words]
const SPORT = { NFL: ['#2b63d6', '#fff'], NHL: ['#f4f5f6', '#14202e'], MLS: ['#1d7a45', '#fff'], Lacrosse: ['#b4521a', '#fff'] };
// The one glass everything is made of: what is behind it, a little soft and a little darker. Where that would still be too bright for white words it is held back more.
const TINT = 0.38, BRIGHT = 108, SHEER = [1 - TINT, 66 * TINT], SMOKE = `rgba(54,58,66,${TINT})`, RIM = 'rgba(255,255,255,0.36)';
// Your own logo, the same for every channel. Nothing here means Rabbit Ears' own
const brand = { id: '', mark: null, always: false };
const setAlways = (v) => { brand.always = !!v; };      // on top of every channel all the time, not only the preview clips
function setBrand(id, bytes) { if (brand.mark) brand.mark.im.delete(); brand.mark = null; brand.id = ''; if (bytes) { brand.mark = markOf(bytes); brand.id = id; } }
class Graphics {
  constructor(W, H) { this.W = W; this.H = H; this.u = W / 100; this.barM = even(5.6 * this.u); this.barT = even(5.8 * this.u); this.msg = this.tick = null; this.tags = {}; this.ran = 0; this.label = this.box('Scores', '#1f5fae', this.barT, 3.3, 3.4, 1.8); }
  box(words, bg, h, size, padL, padR, dot) {
    const u = this.u, f = head(size * u), d = dot ? 2.2 * u : 0, c = new Canvas(even(widthOf(words, f) + (padL + padR) * u + d), h);
    c.rect(bg, 0, 0, c.width, h); if (dot) c.dot(dot, (padL + 0.7) * u, h / 2, 0.7 * u);
    c.text(words, padL * u + d, h / 2 + 0.1 * u, f, '#fff', { middle: true }); return toYuv(c);
  }
  tag(text) { return this.tags[text] ||= this.box(text, '#0b0d10', even(4.2 * this.u), 2.7, 1.2, 1.2, '#ff4b3e'); }
  setMessages(list) {
    list = list.map((t) => t.trim()).filter(Boolean); this.words = list; this.msgGlass = null; if (!list.length) { this.msg = null; return; }
    const u = this.u, f = text(3 * u);
    const at = []; let one = 0; for (const t of list) { at.push(one); one += widthOf(t, f) + 8 * u; } one = even(one);
    const w = Math.min(30000, one * Math.max(1, Math.ceil(this.W / one))), c = new Canvas(w, this.barM); c.rect('#f4f5f6', 0, 0, w, this.barM);
    for (let p = 0; p < w; p += one) list.forEach((t, i) => c.text(t, p + at[i] + 3 * u, this.barM / 2, f, '#14171b', { middle: true }));
    this.msg = toYuv(c);
  }
  // groups: [{ name, games: [{ away, home, when }] }]
  setScores(groups) {
    const key = JSON.stringify(groups); if (key === this.key) return; this.key = key; this.groups = groups; this.tickGlass = null;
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
  draw(frame, t, { message, ticker, tag, speed, tickerSpeed, glass }) {
    if (glass) return this.floating(frame, t, { message, ticker, speed, tickerSpeed, tag });
    const { W, H } = this; let y = H;
    const step = (px, s) => (Math.floor(t * px / 2) * 2) % s.w;
    if (ticker && this.tick) { this.ran += this.W / 1280 * (tickerSpeed || 4); y -= this.barT; const L = this.label.w; blit(frame, W, H, this.tick, L, y, W - L, Math.floor(this.ran / 2) * 2 % this.tick.w); blit(frame, W, H, this.label, 0, y, L, 0); }
    if (message && this.msg) { y -= this.barM; blit(frame, W, H, this.msg, 0, y, W, step(this.W / 1280 * ({ Slow: 2, Normal: 4, Fast: 7 }[speed] || 4), this.msg)); }
    if (tag) { const s = this.tag(tag); blit(frame, W, H, s, even(W - s.w - 3.4 * this.u), even(3.2 * this.u), s.w, 0); }
  }
  // Between videos: a picture of the next one on a sheet of glass, with its channel, its name and when it starts, over its own colors gone soft.
  // base is kept by the caller: all of it but the time left is drawn once, since that changes every minute.
  upNextBase(pic) { const { W, H } = this; let f = null; if (pic) { const c = new Canvas(W, H); c.pixels(pic); const s = toYuv(c); f = Buffer.concat([s.y, s.u, s.v]); } return { pic, haze: this.haze(f) }; }
  upNext({ base, title, channel, at, cfg, now = Date.now() }) {
    const { W, H, u } = this, low = this.floor(cfg), key = [title, channel, at, low, brand.id].join('\n'), sf = text(1.95 * u), time = new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (base.key !== key) {
      const c = new Canvas(W, H), { X, top, w } = this.stage(c, 'Up next', low), h = low - top, pad = 2 * u, ph = Math.min(h - 2 * pad, (w * 0.56) * 9 / 16), pw = ph * 16 / 9, y = top + (h - ph) / 2, L = X + pad + pw + 3 * u, room = X + w - 2.6 * u - L, o = { shade: 0.1 * u, max: room };
      if (base.pic) c.card(base.pic, X + pad, y, pw, ph, 1.5 * u, W, H); else c.round(X + pad, y, pw, ph, 1.5 * u, 'rgba(255,255,255,0.14)');
      const f = text(4 * u), lines = ['']; for (const word of title.split(/\s+/)) { const l = lines.at(-1), t = l ? l + ' ' + word : word; if (!l || widthOf(t, f) <= room) lines[lines.length - 1] = t; else lines.push(word); } if (lines.length > 3) { lines.length = 3; let t = lines[2]; while (t.length > 4 && widthOf(t + '…', f) > room) t = t.slice(0, -1); lines[2] = t + '…'; }
      const step = 4.4 * u, all = 3.4 * u + 1.9 * u + lines.length * step + 1.5 * u + 9.4 * u; let p = top + (h - all) / 2;
      this.chip(c, channel, L, p + 1.7 * u, 3.4, 1.8, '#ffffff', room - 3 * u); p += 5.3 * u; for (const l of lines) { c.text(l, L, p + 3.2 * u, f, '#fff', o); p += step; } p += 1.5 * u;
      c.text('Starts at', L, p + 1.8 * u, sf, '#fff', o); c.text(time, L, p + 5.9 * u, text(3.8 * u), '#fff', o);
      base.key = key; base.frame = Buffer.from(base.haze); this.put(base.frame, { ...this.glass(c), w: W }, 0, 0, W, 0); base.left = { x: even(L), y: even(p + 6.7 * u), w: even(room) };
    }
    const mins = Math.max(0, Math.ceil((at - now) / 60000)), left = mins < 1 ? 'in a moment' : mins === 1 ? 'in 1 minute' : mins < 60 ? `in ${mins} minutes` : `in ${Math.floor(mins / 60)} hr${mins % 60 ? ` ${mins % 60} min` : ''}`;
    const out = Buffer.from(base.frame), t = base.left, c = new Canvas(t.w, even(3.4 * u)); c.clear(); c.text(left, 0, 2 * u, sf, '#ffe3a6', { shade: 0.1 * u, max: t.w }); this.put(out, { ...this.glass(c), w: t.w }, t.x, t.y, t.w, 0); return out;
  }
  // Where the ticker and message begin, or the edge of the screen: a sheet of glass ends here
  floor(cfg) { const n = (cfg.tickerOn && this.tick ? 1 : 0) + (cfg.messageOn && this.msg ? 1 : 0), { h, foot, rest, gap } = this.g; if (cfg.plays === 'spatial') return this.H - foot; return this.isGlass(cfg) ? this.H - (n ? rest : foot) - n * (h + gap) : this.H - this.bars(cfg) - (n ? gap : foot); }
  // The heading, the logo and the sheet itself, the same on Coming up and Up next
  get brand() { return brand.id; }
  get always() { return brand.always && !!brand.mark; }
  // With your own logo, it goes at the top right, and under it, never wider, who it is powered by: on one line if that can be read, or on two
  get head() { return even((brand.mark ? 11.4 : 8.4) * this.u); }
  by(c, right, y, w) {
    const u = this.u, R = 5.722, one = Math.min(1.7 * u, w / 10.1), words = 'Powered by';
    if (one >= 1.15 * u) { const f = text(one * 0.82), a = widthOf(words, f), all = a + one * 0.4 + R * one, x = right - w + (w - all) / 2; c.text(words, x, y + one / 2, f, '#fff', { middle: true, shade: 0.08 * u }); c.logo(x + all, y, one); return; }
    const h = Math.min(1.5 * u, w / R), f0 = text(h * 0.86), f = text(h * 0.86 * Math.min(1, w / widthOf(words, f0))), mid = right - w / 2; c.text(words, mid - widthOf(words, f) / 2, y + h * 0.42, f, '#fff', { middle: true, shade: 0.06 * u }); c.logo(mid + R * h / 2, y + h * 1.02, h);
  }
  stage(c, words, low, view) {
    const { W, u } = this, X = this.g.x, top = this.head, w = W - 2 * X, R = W - X - 1.6 * u; c.clear(); c.text(words, X + 1.6 * u, (brand.mark ? 7.4 : 6) * u, text(4 * u), '#fff', { shade: 0.1 * u });
    if (brand.mark) { const w = c.mark(brand.mark, R, 1 * u, 40 * u, 6.4 * u), m = brand.mark, h = Math.min(6.4 * u, 40 * u * m.h / m.w); this.by(c, R, 1 * u + (6.4 * u + h) / 2 + 0.55 * u, w); } else c.logo(R, 2.65 * u, 3.9 * u);
    if (view !== 0) c.round(X, top, w, view || low - top, 2.5 * u, SMOKE, RIM, Math.max(1, 0.08 * u)); return { X, top, w };
  }
  // The preview channel: which channel, which video, and when all of it is on. Laid over the clip, fading into it.
  // Large is two lines at the bottom. Top and bottom are one thin line, as wide as the picture: side is the black beside it.
  clip({ channel, title, when, only, place, side = 0 }) {
    if (place === 'glass') return this.name({ channel, title, when, only }); if (place === 'top' || place === 'bottom') return this.line({ channel, title, when, only, place, side });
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
    const hf = head(2.4 * u), tf = text(2.9 * u), wf = text(2.1 * u), R = W - side - 1.6 * u, right = when ? widthOf(when, wf) : 0; let x = Math.max(side + 1.6 * u, top && this.beside ? this.g.x + this.beside + 0.6 * u : 0);
    const tag = (words, bg, ink) => { const w = Math.min(widthOf(words, hf), W * 0.3); c.rect(bg, x, mid - 1.75 * u, w + 2.2 * u, 3.5 * u); c.text(words, x + 1.1 * u, mid + 0.1 * u, hf, ink, { middle: true, max: w }); x += w + 2.2 * u; };
    tag(channel, '#0d5c63', '#fff'); if (only) { x += 0.8 * u; tag(only, '#ffc857', '#14171b'); } x += 1.4 * u;
    const room = R - x - (right ? right + 2.5 * u : 0); let t = title; if (widthOf(t, tf) > room) { while (t.length > 4 && widthOf(t + '…', tf) > room) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
    c.text(t, x, mid, tf, '#fff', { middle: true, max: room }); if (when) c.text(when, R - right, mid, wf, '#ffc857', { middle: true });
    return { ...this.glass(c), top };
  }
  // A see-through picture, ready to lay over a frame
  glass(c) {
    const W = c.width, h = c.height;
    const d = c.read(), cw = W / 2, y = new Uint8Array(W * h), ky = new Uint16Array(W * h), uv = [new Uint8Array(cw * h / 2), new Uint8Array(cw * h / 2)], kc = new Uint16Array(cw * h / 2).fill(256); ky.fill(256); c.free();
    for (let j = 0, i = 0; j < h; j++) for (let x = 0; x < W; x++, i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], a = d[i * 4 + 3] / 255; if (!a) continue; ky[i] = 256 - a * 256; y[i] = (16 + 0.1826 * r + 0.6142 * g + 0.0620 * b) * a + 0.5;
    }
    // the color of four points at once, each counting for as much as it is there. Taking one of the four makes a logo look pale and rough
    for (let j = 0, k = 0; j < h; j += 2) for (let x = 0; x < W; x += 2, k++) {
      const q = (j * W + x) * 4; let r = 0, g = 0, b = 0, a = 0; for (const e of [q, q + 4, q + W * 4, q + W * 4 + 4]) { const v = d[e + 3]; if (!v) continue; r += d[e] * v; g += d[e + 1] * v; b += d[e + 2] * v; a += v; } if (!a) continue;
      r /= a; g /= a; b /= a; a /= 1020; kc[k] = 256 - a * 256; uv[0][k] = (128 - 0.1006 * r - 0.3386 * g + 0.4392 * b) * a + 0.5; uv[1][k] = (128 + 0.4392 * r - 0.3989 * g - 0.0403 * b) * a + 0.5;
    }
    return { h, y, ky, uv, kc };
  }
  bars(cfg) { if (this.isGlass(cfg)) return 0; return (cfg.tickerOn && this.tick ? this.barT : 0) + (cfg.messageOn && this.msg ? this.barM : 0); }   // how much of the bottom the ticker and message take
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
    if (o.pane) { this.pane(frame, o.x, o.at, o.w, o.h, 'name'); this.put(frame, o, o.x, o.at, o.w, 0); return; }
    const { W } = this, S = W * this.H, H = o.top ? o.h : this.H - lift, from = W * (H - o.h); for (let i = 0, n = o.y.length; i < n; i++) frame[from + i] = o.y[i] + (frame[from + i] * o.ky[i] >> 8);
    for (let p = 0; p < 2; p++) { const s = o.uv[p], b = S + p * S / 4 + H * W / 4 - s.length; for (let i = 0, n = s.length; i < n; i++) frame[b + i] = s[i] + (frame[b + i] * o.kc[i] >> 8); }
  }
  // ---- Glass: rounded bars over the moving picture, and the Coming up list on a sheet of it
  isGlass(cfg) { return cfg.plays !== 'preview' || !!cfg.clips && cfg.clips.place === 'glass'; }
  get g() { const u = this.u; return this.g_ ||= { h: even(5.2 * u), x: even(1.9 * u), foot: even(1.2 * u), rest: even(0.2 * u), gap: even(0.7 * u) }; }
  // A bar of it with round ends. It works on a few points of the picture, so it keeps up with video. The message is on whiter glass, for dark words
  pane(frame, X, Y, w, h, which) {
    const { W, H } = this, S = W * H, white = which === 'message', dark = which === 'badge'; let keep = white ? 0.34 : SHEER[0];      // the logo stands on darker glass than the words do
    // where each bar takes its points from never changes, so that is worked out once
    const plan = (sw, sh, x, y, ww, hh, cell) => {
      const all = this.plans ||= new Map(), key = `${sw} ${x} ${y} ${ww} ${hh}`; let p = all.get(key); if (p) return p; if (all.size > 60) all.clear();
      const gw = Math.ceil(ww / cell) + 1, M = 3, gh = Math.ceil(hh / cell) + 1 + 2 * M, q = cell >> 2, half = cell >> 1, cols = new Int32Array(gw * 4), rows = new Int32Array(gh * 4), r = hh / 2, from = new Int32Array(hh), soft = new Float32Array(hh);
      for (let i = 0; i < gw; i++) for (let m = 0; m < 4; m++) cols[i * 4 + m] = Math.max(0, Math.min(sw - 1, x + i * cell + m * q - half)); for (let j = 0; j < gh; j++) for (let v = 0; v < 4; v++) rows[j * 4 + v] = Math.max(0, Math.min(sh - 1, y + (j - M) * cell + v * q - half)) * sw;
      for (let j = 0; j < hh; j++) { const e = r - Math.sqrt(Math.max(0, r * r - (r - j - 0.5) ** 2)); from[j] = Math.floor(e); soft[j] = 1 - (e - from[j]); }
      all.set(key, p = { gw, gh, M, cols, rows, from, soft, a: new Float32Array(gw * gh), b: new Float32Array(gw * gh), line: new Float64Array(gw + 1) }); return p;
    };
    const one = (base, sw, sh, x, y, ww, hh, cell, luma) => {
      const { gw, gh, M, cols, rows, from, soft, a, b, line } = plan(sw, sh, x, y, ww, hh, cell), n = gw * gh;
      for (let j = 0, k = 0; j < gh; j++) { const r0 = base + rows[j * 4], r1 = base + rows[j * 4 + 1], r2 = base + rows[j * 4 + 2], r3 = base + rows[j * 4 + 3]; for (let i = 0, c = 0; i < gw; i++, k++, c += 4) { const p = cols[c], q = cols[c + 1], r = cols[c + 2], s = cols[c + 3]; a[k] = (frame[r0 + p] + frame[r0 + q] + frame[r0 + r] + frame[r0 + s] + frame[r1 + p] + frame[r1 + q] + frame[r1 + r] + frame[r1 + s] + frame[r2 + p] + frame[r2 + q] + frame[r2 + r] + frame[r2 + s] + frame[r3 + p] + frame[r3 + q] + frame[r3 + r] + frame[r3 + s]) / 16; } }
      for (let j = 0; j < gh; j++) { const r = j * gw, z = r + gw - 1; b[r] = (a[r] * 3 + a[r + 1]) / 4; for (let k = r + 1; k < z; k++) b[k] = (a[k - 1] + a[k] * 2 + a[k + 1]) / 4; b[z] = (a[z - 1] + a[z] * 3) / 4; }
      for (let j = 0; j < gh; j++) { const r = j * gw, up = j ? r - gw : r, dn = j < gh - 1 ? r + gw : r; for (let i = 0; i < gw; i++) a[r + i] = (b[up + i] + b[r + i] * 2 + b[dn + i]) / 4; }
      if (dark) keep = 0.26; else if (luma && !white) { const seen = []; for (let k = 0; k < n; k += 3) seen.push(a[k]); keep = this.hold(which, seen); }
      if (luma) { const add = white ? 152 : dark ? 13 : SHEER[1]; for (let k = 0; k < n; k++) a[k] = a[k] * keep + add; } else { const m = Math.min(1, keep * 1.12); for (let k = 0; k < n; k++) a[k] = 128 + (a[k] - 128) * m; }
      const by = 1 / cell; for (let j = 0; j < hh; j++) {
        const i0 = from[j], end = ww - i0, v = j / cell + M, gj = v | 0, f = v - gj, row = gj * gw, to = base + (y + j) * sw + x, left = frame[to + i0], right = frame[to + end - 1], c0 = soft[j];
        for (let i = 0; i < gw; i++) line[i] = a[row + i] * (1 - f) + a[row + gw + i] * f + 0.5; line[gw] = line[gw - 1];
        // from one point of the glass to the next in even steps
        for (let g = i0 / cell | 0, i = i0; i < end; g++) { const z = Math.min(end, (g + 1) * cell), d = (line[g + 1] - line[g]) * by; let t = line[g] + (i - g * cell) * d; for (; i < z; i++) { frame[to + i] = t; t += d; } }
        const L = line[i0 / cell | 0], Rr = line[(end - 1) / cell | 0]; frame[to + i0] = left * (1 - c0) + L * c0; frame[to + end - 1] = right * (1 - c0) + Rr * c0;
      }
    };
    one(0, W, H, X, Y, w, h, 8, true); for (let p = 0; p < 2; p++) one(S + p * S / 4, W / 2, H / 2, X / 2, Y / 2, w / 2, h / 2, 4, false);
  }
  // How much of the picture comes through. Over video it changes slowly, so the glass never flickers
  hold(which, seen) {
    seen.sort((p, q) => p - q); const to = Math.min(SHEER[0], (BRIGHT - SHEER[1]) / Math.max(1, seen[Math.floor(seen.length * 0.9)])); if (!which) return to;
    const m = this.held ||= {}, was = m[which]; return m[which] = was === undefined || Math.abs(was - to) > 0.3 ? to : was + (to - was) * 0.08;
  }
  // Lay part of a see-through strip on the frame, going round at its end. soft: how many points it fades over on the left and right
  put(frame, s, X, Y, w, off, softL = 0, softR = 0) {
    const { W, H } = this, S = W * H, sw = s.w, cw = sw / 2, h = s.h;
    const edge = (i, n, l, r) => Math.min(256, l ? i * 256 / l | 0 : 256, r ? (n - 1 - i) * 256 / r | 0 : 256);
    const gaps = s.gaps ||= [gapsOf(s.ky, sw), gapsOf(s.kc, cw)];
    const one = (base, stride, x, y, ww, hh, src, k, kw, o, l, r, gap) => {
      const inR = ww - r; for (let j = 0; j < hh; j++) {
        const row = j * kw, at = base + (y + j) * stride + x; for (let i = 0, q = o; i < ww;) {
          if (q >= kw) q -= kw; const g = gap[row + q]; if (g) { i += g; q += g; continue; }        // nothing here: on to where there is something
          const a = k[row + q], to = at + i; if (l && i < l || r && i >= inR) { const m = edge(i, ww, l, r); frame[to] = (src[row + q] * m >> 8) + (frame[to] * (256 - ((256 - a) * m >> 8)) >> 8); } else frame[to] = src[row + q] + (frame[to] * a >> 8); i++; q++;
        }
      }
    };
    one(0, W, X, Y, w, h, s.y, s.ky, sw, off, softL, softR, gaps[0]); for (let p = 0; p < 2; p++) one(S + p * S / 4, W / 2, X / 2, Y / 2, w / 2, h / 2, s.uv[p], s.kc, cw, off / 2, softL / 2, softR / 2, gaps[1]);
  }
  // A white tag with round ends, as on the bars. Gives back how wide it is
  chip(c, words, x, mid, h, size, bg = '#ffffff', max = 1e9) { const u = this.u, f = text(size * u), w = Math.min(max, widthOf(words, f)); c.round(x, mid - h * u / 2, w + 3 * u, h * u, h * u / 2, bg); c.text(words, x + 1.5 * u, mid, f, '#14171b', { middle: true, max: w }); return w + 3 * u; }
  // Your own logo, on glass at the top left of the clips the whole time. The names go beside it
  badge() {
    if (!brand.mark) return null; if (this.badge_ && this.badge_.id === brand.id) return this.badge_; const { u } = this, { h } = this.g, m = brand.mark, lh = 3.8 * u, lw = Math.min(20 * u, m.w * lh / m.h), w = even(lw + 3.2 * u), c = new Canvas(w, h); c.clear(); this.rim(c, w, h); c.mark(m, 1.6 * u + lw, (h - lh) / 2, lw, lh);
    return this.badge_ = { ...this.glass(c), w, id: brand.id };
  }
  get beside() { const b = this.badge(); return b ? b.w + this.g.gap : 0; }
  layBadge(frame, place) { const b = this.badge(); if (!b) return; const { x, foot, h } = this.g, y = place === 'top' ? even(3.25 * this.u - h / 2) : foot; this.pane(frame, x, y, b.w, h, 'badge'); this.put(frame, b, x, y, b.w, 0); }
  rim(c, w, h) { c.round(0, 0, w, h, h / 2, null, RIM, Math.max(1, 0.08 * this.u)); }
  name({ channel, title, when, only }) {
    const { W, u } = this, { h, x: L } = this.g, X = L + this.beside, most = W - L - X, tf = text(2.4 * u), wf = text(1.9 * u), in_ = 0.85 * u, cf = text(2 * u), chip = (t) => Math.min(widthOf(t, cf), 26 * u) + 3 * u, right = when ? widthOf(when, wf) + 1.4 * u : 0;
    const room = most - in_ - chip(channel) - (only ? chip(only) + 0.7 * u : 0) - right - 1.4 * u - 2.4 * u; let t = title; if (widthOf(t, tf) > room) { while (t.length > 4 && widthOf(t + '…', tf) > room) t = t.slice(0, -1); t = t.trimEnd() + '…'; }
    const tw = Math.min(room, widthOf(t, tf)), w = Math.min(most, even(most - room + tw)), c = new Canvas(w, h), mid = h / 2; c.clear(); this.rim(c, w, h);
    let x = in_; x += this.chip(c, channel, x, mid, 3.75, 2, '#ffffff', 26 * u); if (only) { x += 0.7 * u; x += this.chip(c, only, x, mid, 3.75, 2, '#ffd98a', 26 * u); } x += 1.4 * u;
    c.text(t, x, mid, tf, '#fff', { middle: true, max: tw, shade: 0.09 * u }); if (when) c.text(when, x + tw + 1.4 * u, mid, wf, '#ffe3a6', { middle: true, shade: 0.09 * u });
    return { ...this.glass(c), w, pane: true, x: X, at: this.g.foot };
  }
  // Words that go by, on nothing: the bar behind them is made fresh for every frame
  reel(one, draw) { const { h } = this.g, w = one > 30000 ? 30000 : one * Math.max(1, Math.ceil(this.W / one)), c = new Canvas(w, h); c.clear(); for (let p = 0; p < w; p += one) draw(c, p, h / 2); return { ...this.glass(c), w }; }
  // LIVE, on a small bar of its own at the top right
  sign(words) { return this.signs ||= {}, this.signs[words] ||= (() => { const u = this.u, h = even(4.2 * u), f = head(2.5 * u), w = even(widthOf(words, f) + 5.6 * u), c = new Canvas(w, h); c.clear(); this.rim(c, w, h); c.dot('#ff4b3e', 2.1 * u, h / 2, 0.7 * u); c.text(words, 3.6 * u, h / 2 + 0.1 * u, f, '#fff', { middle: true, shade: 0.09 * u }); return { ...this.glass(c), w }; })(); }
  floating(frame, t, { message, ticker, speed, tickerSpeed, tag }) {
    if (tag) { const s = this.sign(tag), x = this.W - this.g.x - s.w; this.pane(frame, x, this.g.foot, s.w, s.h, 'tag'); this.put(frame, s, x, this.g.foot, s.w, 0); }
    const { W, H, u } = this, { h, x: X, rest, gap } = this.g, w = W - 2 * X, plate = this.plate ||= (() => { const c = new Canvas(w, h); c.clear(); this.rim(c, w, h); const in_ = 0.85 * u, k = this.chip(c, 'Scores', in_, h / 2, 3.75, 2); return { ...this.glass(c), w, after: even(in_ + k + 0.7 * u) }; })(); let y = H - rest;     // as low as it goes
   
    if (ticker && this.tick) {
      const s = this.tickGlass ||= (() => {
        const f = text(2.4 * u), hf = head(2.2 * u), games = this.groups.flatMap((g) => g.games.map((m) => { const k = widthOf(g.name, hf) + 1.6 * u, a = widthOf(m.away, f), b = widthOf(m.home, f); return { g: g.name, m, k, a, b, w: k + a + b + widthOf(m.when, f) + 2.7 * u + 3.2 * u }; })), one = even(games.reduce((n, x) => n + x.w, 0));
        return this.reel(one, (c, p, mid) => { for (const { g, m, k, a, b, w } of games) { const [bg, ink] = SPORT[g] || SPORT.NHL; let x = p; c.round(x, mid - 1.45 * u, k, 2.9 * u, 0.6 * u, bg); c.text(g, x + 0.8 * u, mid + 0.05 * u, hf, ink, { middle: true }); x += k + 0.9 * u; const o = { middle: true, shade: 0.09 * u }; c.text(m.away, x, mid, f, '#fff', o); x += a + 0.9 * u; c.text(m.home, x, mid, f, '#fff', o); x += b + 0.9 * u; c.text(m.when, x, mid, f, '#ffe3a6', o); p += w; } });
      })();
      this.ran += W / 1280 * (tickerSpeed || 4); y -= h; this.pane(frame, X, y, w, h, 'ticker'); this.put(frame, plate, X, y, w, 0); this.put(frame, s, X + plate.after, y, w - plate.after - even(1.2 * u), Math.floor(this.ran / 2) * 2 % s.w, even(1.2 * u), even(3 * u)); y -= gap;
    }
    if (message && this.msg) {
      const s = this.msgGlass ||= (() => { const f = text(2.4 * u), at = []; let one = 0; for (const m of this.words) { at.push(one); one += widthOf(m, f) + 5 * u; } return this.reel(even(one), (c, p, mid) => this.words.forEach((m, i) => c.text(m, p + at[i], mid, f, '#14171b', { middle: true }))); })(), step = W / 1280 * ({ Slow: 2, Normal: 4, Fast: 7 }[speed] || 4);
      y -= h; this.pane(frame, X, y, w, h, 'message'); this.put(frame, s, X + even(1.6 * u), y, w - 2 * even(1.6 * u), Math.floor(t * step / 2) * 2 % s.w, even(2 * u), even(2 * u));
    }
  }
  // The picture before the list, gone soft: only its colors are left. A bright one is darkened more, so words can be read on it
  haze(f, lift = 0) {
    const { W, H } = this, S = W * H, gw = 34, gh = 20, side = this.side(lift), out = Buffer.allocUnsafe(S * 1.5), noise = this.noise ||= Float32Array.from({ length: 4099 }, () => Math.random()); let k = 0.8;
    [[0, W, H, 1], [S, W / 2, H / 2, 2], [S * 1.25, W / 2, H / 2, 2]].forEach(([base, w, h, d], plane) => {
      let a = new Float32Array(gw * gh), b = new Float32Array(gw * gh); const x0 = side / d, ww = w - 2 * x0, hh = h - lift / d;
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { if (!f) { a[j * gw + i] = plane === 0 ? 118 - j * 3 - i : plane === 1 ? 138 + i * 0.4 : 104 + j * 1.2; continue; } let t = 0; for (let v = 0; v < 6; v++) for (let m = 0; m < 6; m++) t += f[base + Math.min(h - 1, (j + v / 6) * hh / gh | 0) * w + Math.min(w - 1, x0 + (i + m / 6) * ww / gw | 0)]; a[j * gw + i] = t / 36; }
      for (let pass = 0; pass < 3; pass++) { for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let t = 0; for (let q = -2; q <= 2; q++) t += a[j * gw + Math.max(0, Math.min(gw - 1, i + q))]; b[j * gw + i] = t / 5; } for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { let t = 0; for (let q = -2; q <= 2; q++) t += b[Math.max(0, Math.min(gh - 1, j + q)) * gw + i]; a[j * gw + i] = t / 5; } }
      if (!plane) { let top = 0; for (const v of a) top = Math.max(top, v - 16); k = Math.min(k, 112 / Math.max(1, top)); }
      for (let i = 0; i < a.length; i++) a[i] = plane ? 128 + Math.max(-60, Math.min(60, (a[i] - 128) * Math.min(1.1, k * 1.5))) : 22 + (a[i] - 16) * k;
      for (let y = 0, n = 0; y < h; y++) { const v = y * (gh - 1) / h, j = v | 0, q = v - j, r = j * gw; for (let x = 0; x < w; x++) { const p = x * (gw - 1) / w, i = p | 0, z = p - i, A = a[r + i] * (1 - q) + a[r + gw + i] * q, B = a[r + i + 1] * (1 - q) + a[r + gw + i + 1] * q; out[base + y * w + x] = A + (B - A) * z + noise[n = n === 4098 ? 0 : n + 1]; } }
    });
    return out;
  }
  lineup(rows, pw, ph) { return { rows, pw, ph }; }
  // The sheet and the lines on it, for the room there is above the ticker and message
  sheet(f, haze, cfg) {
    const { W, H, u } = this, X = this.g.x, top = this.head, low = this.floor(cfg);
    // the rows grow to fill the room, up to a point; when they don't all fit, as many as do and the rest roll by
    const { rows } = f, room = low - top, fit = Math.max(1, Math.floor(room / (7.7 * u))), long = rows.length > fit, step = Math.floor(Math.min(11.6 * u, room / (long ? fit : Math.max(1, rows.length))) / 2) * 2, view = (long ? fit : Math.max(1, rows.length)) * step, w = W - 2 * X;
    const z = Math.max(1, Math.min(1.35, step / (8.2 * u))), ph = Math.min(step - 1.5 * u, 6.3 * u * z), pw = ph * f.pw / f.ph;
    const c = new Canvas(W, H); this.stage(c, 'Coming up', low, view);
    const back = Buffer.from(haze); this.put(back, { ...this.glass(c), w: W }, 0, 0, W, 0);
    const list = new Canvas(w, rows.length * step || 2), dim = 'rgba(255,255,255,0.92)', shade = 0.08 * u, q = u * z, big = text(2.6 * q), small = text(1.55 * q), tf = text(2.1 * q), pf = text(1.75 * q), L = 1.6 * u, R = w - 2.2 * u; list.clear();
    rows.forEach((o, i) => {
      const y = i * step, mid = y + step / 2, x = L + pw + 1.8 * u, now = o.a === 'On now', aw = now ? widthOf(o.a, pf) + 2.2 * q : widthOf(o.a, tf), side = Math.max(aw, widthOf(o.b, small)), space = R - x - side - 2.5 * u, py = Math.round(mid - ph / 2);
      if (i || long) list.rect('rgba(255,255,255,0.18)', L, y, w - 2 * L, Math.max(1, 0.08 * u));
      if (o.pic) list.card(o.pic, L, py, pw, ph, 0.9 * u, f.pw, f.ph); else { list.round(L, py, pw, ph, 0.9 * u, 'rgba(255,255,255,0.14)'); const a = ph * 0.34, cx = L + pw / 2 - a * 0.2; list.round(cx - a * 0.72, mid - a / 2, a * 1.3, a, a * 0.2, 'rgba(255,255,255,0.86)'); list.round(cx + a * 0.68, mid - a * 0.28, a * 0.42, a * 0.56, a * 0.1, 'rgba(255,255,255,0.86)'); }     // no picture yet: a small camera
      const m = o.then ? 0 : 1.05 * q; list.text(o.name, x, mid - 1.95 * q + m, small, dim, { max: space, shade }); list.text(o.title, x, mid + 0.75 * q + m, big, '#fff', { max: space, shade }); if (o.then) list.text(o.then, x, mid + 2.85 * q, small, dim, { max: space, shade });
      if (now) { list.round(R - aw, mid - 2.75 * q, aw, 2.75 * q, 1.375 * q, '#ffffff'); list.text(o.a, R - aw + 1.1 * q, mid - 1.38 * q, pf, '#14171b', { middle: true }); } else list.text(o.a, R - aw, mid - 0.45 * q, tf, '#fff', { shade }); list.text(o.b, R - widthOf(o.b, small), mid + 1.95 * q, small, dim, { shade });
    });
    return { back, list: { ...this.glass(list), w }, X, top, view, long };
  }
  // If there are more channels than fit, the list keeps rolling the same way, and the first one follows the last.
  roll(f, haze, at, cfg) {
    const { W, H, u } = this, key = [this.isGlass(cfg), cfg.tickerOn && !!this.tick, cfg.messageOn && !!this.msg, brand.id].join(); if (f.key !== key || f.haze !== haze) { f.key = key; f.haze = haze; f.done = this.sheet(f, haze, cfg); f.still = null; }
    const { back, list, X, top, view, long } = f.done; if (!long && f.still) return f.still;
    const out = Buffer.from(back), S = W * H, w = list.w, from = long ? even(Math.max(0, at - 3) * 2.8 * u) % list.h : 0, moving = long && at > 3, soft = moving ? even(1.6 * u) : 0;
    const one = (base, stride, x, y, ww, n, src, k, total, o, s) => { for (let j = 0; j < n; j++) { const m = s ? Math.min(256, (j + 1) * 256 / s | 0, (n - j) * 256 / s | 0) : 256; let q = (o + j) % total * ww, to = base + (y + j) * stride + x; for (let i = 0; i < ww; i++, q++, to++) { const a = k[q]; if (a === 256) continue; out[to] = m === 256 ? src[q] + (out[to] * a >> 8) : (src[q] * m >> 8) + (out[to] * (256 - ((256 - a) * m >> 8)) >> 8); } } };
    one(0, W, X, top, w, view, list.y, list.ky, list.h, from, soft); for (let p = 0; p < 2; p++) one(S + p * S / 4, W / 2, X / 2, top / 2, w / 2, view / 2, list.uv[p], list.kc, list.h / 2, from / 2, soft / 2);
    if (!long) f.still = out; return out;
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
module.exports = { Graphics, thumb, setBrand, setAlways };
