'use strict';
// A small drawing canvas for lib/graphics.js. The engine is WebAssembly, so there is no Mac library for macOS to approve or block.
const fs = require('fs'), path = require('path');
const dir = (p) => path.dirname(require.resolve(p + '/package.json')), files = (p, ...n) => n.map((f) => path.join(dir(p), 'files', f)).filter(fs.existsSync);
const FONTS = {
  Text: files('@fontsource/barlow', 'barlow-latin-600-normal.woff2', 'barlow-latin-ext-600-normal.woff2', 'barlow-vietnamese-600-normal.woff2'),
  Head: files('@fontsource/barlow-condensed', 'barlow-condensed-latin-700-normal.woff2', 'barlow-condensed-latin-ext-700-normal.woff2'),
  Emoji: files('@fontsource/noto-color-emoji', 'noto-color-emoji-emoji-400-normal.woff2'),
};
const REST = ['/System/Library/Fonts/Supplemental/Arial Unicode.ttf', '/Library/Fonts/Arial Unicode.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf'];   // other alphabets, from the Mac
let CK, fonts, rest = false; const names = {};
const add = (k, list) => { names[k] = list.map((f, i) => { fonts.registerFont(fs.readFileSync(f), k + i); return k + i; }); };
const ready = require('canvaskit-wasm/bin/full/canvaskit.js')({ locateFile: (f) => path.join(dir('canvaskit-wasm'), 'bin', 'full', f) }).then((k) => { CK = k; fonts = CK.TypefaceFontProvider.Make(); for (const [n, l] of Object.entries(FONTS)) add(n, l); names.Rest = []; });

// font: { size, family: 'Text' or 'Head' }
function lay(text, font, color) {
  if (!rest && /[^\u0000-\u024f\u1e00-\u1eff\u2000-\u20cf\u2100-\u214f\ufe0f\u200d]/u.test(text.replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}/gu, ''))) { rest = true; const f = REST.find((x) => fs.existsSync(x)); if (f) add('Rest', [f]); }
  const b = CK.ParagraphBuilder.MakeFromFontProvider(new CK.ParagraphStyle({ maxLines: 1, textStyle: { color: CK.parseColorString(color), fontSize: font.size, fontFamilies: [...new Set([...names[font.family], ...names.Text, ...names.Rest, ...names.Emoji])] } }), fonts);
  b.addText(text.replace(/[\r\n]+/g, ' ')); const p = b.build(); b.delete(); p.layout(1e6); return p;
}
function widthOf(text, font) { const p = lay(text, font, '#000'), w = p.getMaxIntrinsicWidth(); p.delete(); return w; }

class Canvas {
  constructor(w, h) { this.width = w; this.height = h; this.surface = CK.MakeSurface(w, h); this.c = this.surface.getCanvas(); this.paint = new CK.Paint(); this.paint.setAntiAlias(true); }
  color(c) { this.paint.setShader(null); this.paint.setColor(CK.parseColorString(c)); return this.paint; }
  rect(color, x, y, w, h) { this.c.drawRect(CK.XYWHRect(x, y, w, h), this.color(color)); }
  dot(color, x, y, r) { this.c.drawCircle(x, y, r, this.color(color)); }
  // y is the line the letters stand on, or with middle the centre of the line. A text longer than max is squeezed to fit.
  text(text, x, y, font, color, { middle, max } = {}) {
    if (middle) y += font.size * 0.4; const p = lay(text, font, color), w = p.getMaxIntrinsicWidth(), s = max && w > max ? max / w : 1;
    this.c.save(); this.c.translate(x, y); this.c.scale(s, 1); this.c.drawParagraph(p, 0, -p.getAlphabeticBaseline()); this.c.restore(); p.delete();
  }
  fade(top, bottom, y0, y1) { const s = CK.Shader.MakeLinearGradient([0, y0], [0, y1], [CK.parseColorString(top), CK.parseColorString(bottom)], null, CK.TileMode.Clamp); this.paint.setColor(CK.BLACK); this.paint.setShader(s); this.c.drawRect(CK.XYWHRect(0, 0, this.width, this.height), this.paint); this.paint.setShader(null); s.delete(); }
  pixels(rgba) { this.c.writePixels(rgba, this.width, this.height, 0, 0, CK.AlphaType.Unpremul, CK.ColorType.RGBA_8888, CK.ColorSpace.SRGB); }
  stamp(rgba, x, y, w, h) { this.c.writePixels(rgba, w, h, Math.round(x), Math.round(y), CK.AlphaType.Unpremul, CK.ColorType.RGBA_8888, CK.ColorSpace.SRGB); }
  // fills the whole canvas with the picture, cutting off what does not fit
  cover(bytes) {
    const im = picture(bytes), W = this.width, H = this.height, w = im.width(), h = im.height(), s = Math.max(W / w, H / h), small = im.makeCopyWithDefaultMipmaps();
    this.c.drawImageRectOptions(small, CK.XYWHRect(0, 0, w, h), CK.XYWHRect((W - w * s) / 2, (H - h * s) / 2, w * s, h * s), CK.FilterMode.Linear, CK.MipmapMode.Linear, this.color('#000')); small.delete(); im.delete();
  }
  read() { return this.c.readPixels(0, 0, { width: this.width, height: this.height, colorType: CK.ColorType.RGBA_8888, alphaType: CK.AlphaType.Unpremul, colorSpace: CK.ColorSpace.SRGB }); }
  jpeg(quality) { const i = this.surface.makeImageSnapshot(), b = Buffer.from(i.encodeToBytes(CK.ImageFormat.JPEG, quality)); i.delete(); return b; }
  free() { this.paint.delete(); this.surface.delete(); }
}
function picture(bytes) { const i = CK.MakeImageFromEncoded(bytes); if (!i) throw new Error('Not a picture'); return i; }
const isPicture = (bytes) => { try { picture(bytes).delete(); return true; } catch { return false; } };
module.exports = { ready, Canvas, widthOf, isPicture };
