'use strict';
// Backups of what a website has saved on this Mac: one file out, one file in. A backup is an ordinary .tgz with a
// note about itself in front, then a folder called data. A file from somewhere else is looked through before anything is replaced.
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');
const NOTE = 'rabbit-ears-storage.json', SUPPORT = path.join('Library', 'Application Support');
class Bad extends Error {}
const run = (args) => new Promise((ok, no) => execFile('tar', args, { timeout: 3600000, maxBuffer: 1 << 28, env: { ...process.env, COPYFILE_DISABLE: '1', LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' } }, (e, out) => e ? no(e) : ok(out)));
const stamp = (d = new Date()) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; };
const free = (f) => { const x = path.parse(f); let to = f; for (let i = 2; fs.existsSync(to); i++) to = path.join(x.dir, `${x.name} ${i}${x.ext}`); return to; };
// Plain files and folders only: a shortcut could lead out of the folder
function copy(from, to) { fs.cpSync(from, to, { recursive: true, preserveTimestamps: true, mode: fs.constants.COPYFILE_FICLONE, filter: (f) => { const s = fs.lstatSync(f); return s.isFile() || s.isDirectory(); } }); }
function count(dir) { let files = 0, bytes = 0; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { const c = count(f); files += c.files; bytes += c.bytes; } else if (e.isFile()) { files++; bytes += fs.statSync(f).size; } else throw new Bad('That file has something in it that does not belong in a backup, so it was not used.'); } return { files, bytes }; }

// Step one, while the website waits: a copy. Step two, afterwards: the file.
function snap(dir, tmp) { const work = fs.mkdtempSync(path.join(tmp, 'export-')); fs.mkdirSync(path.join(work, 'data'), { mode: 0o700 }); copy(dir, path.join(work, 'data')); return work; }
async function pack(work, dir, folder) {
  const rel = path.relative(os.homedir(), dir), to = free(path.join(folder, `Website storage ${stamp()}.tgz`)), part = to + '.part', c = count(path.join(work, 'data'));
  fs.writeFileSync(path.join(work, NOTE), JSON.stringify({ kind: 'rabbit-ears-storage', version: 1, made: Date.now(), ...c, folder: path.dirname(rel) === SUPPORT ? rel : '' }));
  try { fs.writeFileSync(part, '', { mode: 0o600 }); await run(['-czf', part, '-C', work, NOTE, 'data']); fs.renameSync(part, to); } catch (e) { fs.rmSync(part, { force: true }); throw e; } return { file: to, ...c };
}
// Looks a backup through and unpacks it to one side. Nothing in use is touched.
async function check(file, tmp) {
  const no = () => new Bad('That is not a website storage backup made by Rabbit Ears.'), work = fs.mkdtempSync(path.join(tmp, 'import-'));
  try {
    let names, kinds; try { names = (await run(['-tzf', file])).split('\n').filter(Boolean); kinds = (await run(['-tvzf', file])).split('\n').filter(Boolean); } catch { throw no(); }
    if (names[0] !== NOTE || names.some((n, i) => i ? !/^data(\/|$)/.test(n) || n.split('/').includes('..') : false) || kinds.some((k) => !/^[-d]/.test(k))) throw no();
    try { await run(['-xzf', file, '-C', work, '--no-same-owner']); } catch (e) { throw new Bad(e.code === 'ENOSPC' || /space/i.test(e.message) ? 'There is not enough space on this Mac for that backup.' : 'That backup is damaged and was not used.'); }
    let note; try { note = JSON.parse(fs.readFileSync(path.join(work, NOTE), 'utf8')); } catch { throw no(); } if (note.kind !== 'rabbit-ears-storage') throw no(); if (note.version !== 1) throw new Bad('That backup was made by a newer Rabbit Ears. Update this one first.');
    const data = path.join(work, 'data'); if (!fs.existsSync(data)) throw no(); const c = count(data); if (c.files !== note.files || c.bytes !== note.bytes) throw new Bad('That backup is damaged and was not used.');
    return { work, data, made: +note.made || 0, folder: typeof note.folder === 'string' && path.dirname(note.folder) === SUPPORT ? note.folder : '', ...c };
  } catch (e) { fs.rmSync(work, { recursive: true, force: true }); throw e; }
}
// Puts a folder in the place of another, and says where the old one went. If anything goes wrong the old one is back.
function swap(from, dir) {
  fs.mkdirSync(path.dirname(dir), { recursive: true }); const side = free(dir + '.incoming'); let kept = '';
  try { try { fs.renameSync(from, side); } catch (e) { if (e.code !== 'EXDEV') throw e; copy(from, side); }
    if (fs.existsSync(dir)) { fs.chmodSync(side, fs.statSync(dir).mode & 0o777); kept = free(`${dir} before ${stamp()}`); fs.renameSync(dir, kept); } else fs.chmodSync(side, 0o700); fs.renameSync(side, dir);
  } catch (e) { if (kept && !fs.existsSync(dir)) fs.renameSync(kept, dir); fs.rmSync(side, { recursive: true, force: true }); throw e; } return kept;
}
module.exports = { snap, pack, check, swap, Bad, SUPPORT };
