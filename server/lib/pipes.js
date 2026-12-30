'use strict';
// How raw pictures travel between this server and ffmpeg. Node's own way is a socket, which on a Mac carries only a few
// kilobytes at a time, and one picture is over a megabyte. A named pipe carries more. Both are timed on this computer
// at the start, and the named pipe is used only if it works and is clearly quicker.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), net = require('net'), os = require('os'), path = require('path');
const K = fs.constants; let fast = process.env.PIPES === '1', dir = null, n = 0;
process.on('exit', () => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

// `out`: the other program writes and we read. Otherwise we write and it reads. null means use the ordinary way.
function open(out, want = fast) {
  if (!want) return null; const fds = [];
  try {
    dir ||= fs.mkdtempSync(path.join(os.tmpdir(), 'rabbit-ears-pipes-')); const f = path.join(dir, 'p' + n++), o = (flags) => { const x = fs.openSync(f, flags); fds.push(x); return x; };
    execFileSync('mkfifo', ['-m', '600', f], { stdio: 'ignore' });
    const r = o(K.O_RDONLY | K.O_NONBLOCK), w = o(out ? K.O_WRONLY : K.O_WRONLY | K.O_NONBLOCK), theirs = out ? w : o(K.O_RDONLY), ours = out ? r : w;
    if (!out) fs.closeSync(fds.shift()); fs.unlinkSync(f);
    const sock = new net.Socket({ fd: ours, readable: out, writable: !out }); if (!out) sock.on('error', () => {});
    return { theirs, sock, started() { fs.closeSync(theirs); } };
  } catch (e) { for (const x of fds) try { fs.closeSync(x); } catch {} console.error('The quicker way to move pictures is not available: ' + e.message); fast = false; return null; }
}
function time(want, bytes, count) {
  return new Promise((ok) => {
    const p = open(false, want); if (want && !p) return ok(Infinity);
    const c = spawn('cat', [], { stdio: [p ? p.theirs : 'pipe', 'ignore', 'ignore'] }), s = p ? p.sock : c.stdin; if (p) p.started(); s.on('error', () => done(Infinity)); c.on('error', () => done(Infinity));
    let over = false; const b = Buffer.alloc(bytes), t = performance.now(), stop = setTimeout(() => done(Infinity), 5000), done = (ms) => { if (over) return; over = true; clearTimeout(stop); s.destroy(); c.kill('SIGKILL'); ok(ms); };
    let i = 0; const go = (e) => { if (e) return done(Infinity); if (i++ < count) s.write(b, go); else done((performance.now() - t) / count); }; go();
  });
}
async function choose(bytes) {
  if (process.env.PIPES) return; const was = await time(false, bytes, 60), now = await time(true, bytes, 60); fast = now < was * 0.75;
  console.log(`Moving one picture between programs takes ${was.toFixed(1)} ms the ordinary way and ${now.toFixed(1)} ms through a pipe. Using the ${fast ? 'pipe' : 'ordinary way'}.`);
}
module.exports = { open, choose };
