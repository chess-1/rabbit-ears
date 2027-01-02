'use strict';
// Music from internet radio stations, in place of a channel's own sound.
// The list of stations is Radio Browser, a free community directory (radio-browser.info).
const { spawn } = require('child_process'), { FFMPEG } = require('./decoder');
const DIRECTORY = process.env.RADIO_API ? [process.env.RADIO_API] : ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info', 'https://all.api.radio-browser.info'], AGENT = { 'User-Agent': 'RabbitEars/1.0 (home TV server)' };
const KINDS = { hits: ["Today's hits", 'top 40'], pop: ['Pop', 'pop'], '80s': ['80s', '80s'], '90s': ['90s', '90s'], country: ['Country', 'country'], rock: ['Rock', 'rock'], classicrock: ['Classic rock', 'classic rock'], hiphop: ['Hip hop', 'hip hop'], dance: ['Dance', 'dance'], jazz: ['Jazz', 'jazz'], chill: ['Chill', 'chillout'], classical: ['Classical', 'classical'], christmas: ['Christmas', 'christmas'] };
const saved = new Map();
async function ask(where) { let err; for (const d of DIRECTORY) { try { const r = await fetch(d + where, { headers: AGENT, signal: AbortSignal.timeout(8000) }); if (r.ok) return await r.json(); err = new Error('answered ' + r.status); } catch (e) { err = e; } } throw err; }
const tidy = (list) => { const seen = new Set(), out = []; for (const s of Array.isArray(list) ? list : []) { const name = String(s.name || '').replace(/\s+/g, ' ').trim().slice(0, 80), url = String(s.url_resolved || s.url || ''), k = name.toLowerCase(); if (!name || !/^https?:\/\//i.test(url) || s.hls || /\.m3u8/i.test(url) || seen.has(k)) continue; seen.add(k); out.push({ id: String(s.stationuuid || ''), name, url, from: [s.state, s.countrycode].filter(Boolean).join(', ').slice(0, 60) }); } return out; };
// The most played stations of a kind, or by name. American ones first, then the rest of the world.
async function stations({ kind, name }) {
  const key = kind ? 'k' + kind : 'n' + name.toLowerCase(), old = saved.get(key); if (old && Date.now() - old.at < 6 * 3600e3) return old.list;
  const q = (more) => ask('/json/stations/search?' + new URLSearchParams({ ...(kind ? { tag: KINDS[kind][1] } : { name }), hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '40', ...more }));
  let list = tidy(await q({ countrycode: 'US' })); if (list.length < 8) list = tidy([...list.map((x) => ({ ...x, stationuuid: x.id, state: x.from })), ...await q({})]); list = list.slice(0, 20); saved.set(key, { at: Date.now(), list }); return list;
}
// The beginning of an answer, however long it is
async function few(body, most) { const a = []; let n = 0; for await (const b of body) { a.push(b); if ((n += b.length) >= most) break; } return Buffer.concat(a).toString('utf8').slice(0, most); }
// A station is someone else's: only plain sound is read from it, by the few readers that takes, and nothing it says can make ffmpeg open anything else
const ONLY = ['-protocol_whitelist', 'pipe', '-format_whitelist', 'mp3,aac,ogg,flac,mpegts,mov,mp4,wav', '-codec_whitelist', 'mp3,mp3float,aac,aac_fixed,aac_latm,vorbis,opus,libopus,libvorbis,flac,pcm_s16le,mp2,mp2float'];
// A pasted link can be a small playlist file that points at the real stream.
async function openStream(url, signal, deep = 0) {
  const r = await fetch(url, { headers: AGENT, signal, redirect: 'follow' }); if (!r.ok || !r.body) throw new Error('The station did not answer.');
  if (/mpegurl|scpls|x-pls/i.test(r.headers.get('content-type') || '') || /\.(m3u|pls)(\?|$)/i.test(url)) { const t = await few(r.body, 20000), m = /https?:\/\/[^\s"']+/i.exec(t); if (deep > 2 || !m || t.includes('#EXT-X')) throw new Error('That link is a kind of stream this can\'t play.'); return openStream(m[0], signal, deep + 1); }
  if (/text\/html/i.test(r.headers.get('content-type') || '')) throw new Error('That link is a web page, not a stream.'); return r.body;
}

class Radio {
  constructor({ list, fps, onStation = () => {} }) { Object.assign(this, { list, at: 0, fps, onStation, state: 'connecting', error: '', buf: [], len: 0, on: false, n: 0, tries: 0 }); this.connect(); }
  get station() { return this.list[this.at]; }
  async connect() {
    if (this.closed) return; const mine = this.job = {}, stop = this.stopper = new AbortController(), s = this.station; let p = null; this.state = this.on ? this.state : 'connecting';
    const again = (why) => { if (this.job !== mine || this.closed) return; this.job = null; clearTimeout(this.watch); stop.abort(); if (p) p.kill('SIGKILL'); this.error = why; this.tries++;
      // a station that never played: go on to the next in the list, if there is one
      if (!mine.played && this.at < this.list.length - 1) { this.at++; this.onStation(this.station); } else if (this.tries > 2) this.state = 'error';
      this.timer = setTimeout(() => this.connect(), Math.min(60000, 1000 * 2 ** Math.min(6, this.tries - 1))); };
    const alive = () => { clearTimeout(this.watch); this.watch = setTimeout(() => again('The station went quiet.'), 15000); }; alive();
    try {
      const body = await openStream(s.url, stop.signal); if (this.job !== mine) return;
      p = this.p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...ONLY, '-i', 'pipe:0', '-map', '0:a:0', '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'] });
      p.stdin.on('error', () => {}); p.on('error', (e) => again(e.message)); p.on('close', () => again('The station stopped.'));
      p.stdout.on('data', (b) => { if (this.job !== mine) return; alive(); mine.played = true; this.tries = 0; this.state = 'playing'; this.error = ''; this.buf.push(b); this.len += b.length; while (this.len > 192000 * 20) this.len -= this.buf.shift().length; });   // never fall far behind
      for await (const c of body) { if (this.job !== mine) return; if (!p.stdin.write(c)) await new Promise((ok) => { p.stdin.once('drain', ok); p.once('close', ok); }); } p.stdin.end();
    } catch (e) { again(e.name === 'AbortError' ? 'The station went quiet.' : e.message === 'fetch failed' ? 'The station did not answer.' : e.message); }
  }
  // sound for one picture, or null while there is not enough yet
  read(bytes, volume = 1) {
    if (!this.on && this.len >= 192000 * 1.5) { this.on = true; this.n = 0; } if (this.on && this.len < bytes) this.on = false; if (!this.on) return null;
    const out = Buffer.allocUnsafe(bytes); let o = 0; while (o < bytes) { const c = this.buf[0], n = Math.min(c.length, bytes - o); c.copy(out, o, 0, n); o += n; if (n === c.length) this.buf.shift(); else this.buf[0] = c.subarray(n); } this.len -= bytes;
    const g = volume * Math.min(1, ++this.n / this.fps); if (g !== 1) for (let i = 0; i < bytes; i += 2) out.writeInt16LE(Math.round(out.readInt16LE(i) * g), i); return out;
  }
  close() { this.closed = true; this.job = null; clearTimeout(this.watch); clearTimeout(this.timer); if (this.stopper) this.stopper.abort(); if (this.p) this.p.kill('SIGKILL'); this.buf = []; this.len = 0; }
}
module.exports = { Radio, stations, KINDS };
