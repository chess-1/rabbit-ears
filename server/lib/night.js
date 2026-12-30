'use strict';
// Turns the Mac's screens off while the channels carry on, and says how the Mac is doing.
const { execFile } = require('child_process'), mac = process.platform === 'darwin';
const run = (cmd, ...a) => new Promise((ok) => execFile(cmd, a, { timeout: 8000 }, (e, o, x) => ok(e && !o ? '' : String(o) + String(x || ''))));
const info = { power: '', battery: null, lock: '' };                    // power: 'plugged', 'battery' or '' when there is no battery to ask about
async function look() {
  if (!mac) return; const b = await run('pmset', '-g', 'batt'), l = await run('sysadminctl', '-screenLock', 'status'), m = /(\d+)%/.exec(b); info.battery = m ? +m[1] : null; info.power = /AC Power/.test(b) ? 'plugged' : /Battery Power/.test(b) ? 'battery' : '';
  info.lock = /immediate/i.test(l) ? 'now' : /screenLock is off/i.test(l) ? 'off' : /(\d+(\.\d+)?) sec/i.test(l) ? 'later' : '';
}
const idle = async () => { const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(await run('ioreg', '-r', '-d', '1', '-c', 'IOHIDSystem')); return m ? +m[1] / 1e9 : 0; };
const off = () => mac ? run('pmset', 'displaysleepnow') : Promise.resolve('');
// Is it time? idle in seconds since the mouse or keyboard was touched, minute of the day, and what was done last.
function due(o, { idle, minute, day }, was) {
  if (o.idle && idle >= o.idle * 60) return 'idle';
  if (!o.nightly) return ''; const [h, m] = o.at.split(':').map(Number), since = (minute - (h * 60 + m) + 1440) % 1440;
  return since < 360 && idle >= 120 && was !== (since > minute ? day - 1 : day) ? 'night' : '';
}
class Night {
  constructor({ cfg, save }) { this.cfg = cfg; this.save = save; this.done = false; look(); this.timers = [setInterval(look, 60000), setInterval(() => this.check(), 30000)]; this.timers.forEach((t) => t.unref()); }
  async check() {
    const o = this.cfg; if (!mac || !o.idle && !o.nightly) return; const i = await idle(); if (i < 60) this.done = false; if (this.done) return;
    const d = new Date(), minute = d.getHours() * 60 + d.getMinutes(), day = Math.floor((d - d.getTimezoneOffset() * 60000) / 864e5), why = due(o, { idle: i, minute, day }, this.night); if (!why) return;
    if (/PreventUserIdleDisplaySleep\s+1/.test(await run('pmset', '-g', 'assertions'))) return;   // something on this Mac is showing a video or a call
    if (why === 'night') { const [h, m] = o.at.split(':').map(Number); this.night = minute < h * 60 + m ? day - 1 : day; } this.done = true; await off();
  }
  now() { this.done = true; return off(); }
}
module.exports = { Night, info, due, lockSettings: () => mac ? run('open', 'x-apple.systempreferences:com.apple.Lock-Screen-Settings.extension') : Promise.resolve('') };
