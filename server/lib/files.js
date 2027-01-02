'use strict';
// Taking videos away: to the Trash when a channel is removed, gone for good on a reset.
// Only video files in Rabbit Ears' own folders are ever touched. Picture folders and the website folder belong to you.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process'), { TYPES } = require('./playlist');

const videosIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.isDirectory() && !e.name.startsWith('.') && TYPES.has(path.extname(e.name).toLowerCase())).map((e) => path.join(dir, e.name)); } catch { return []; } };
const count = (files) => ({ videos: files.length, bytes: files.reduce((a, f) => { try { return a + fs.statSync(f).size; } catch { return a; } }, 0) });
// an empty channel folder goes too; one that still holds something of yours stays
const tidy = (dir) => { try { fs.rmSync(path.join(dir, '.DS_Store'), { force: true }); fs.rmdirSync(dir); } catch {} };
const TRASH = 'function run(a){ObjC.import("Foundation");a.forEach(function(p){var u=$.NSURL.fileURLWithPath(p);if(!$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(u,null,null))throw new Error("not moved")})}';
const toTrash = (files) => new Promise((ok, no) => execFile('osascript', ['-l', 'JavaScript', '-e', TRASH, ...files], { timeout: 120000 }, (e) => e ? no(e) : ok()));
async function takeAway(files, mac) { if (!mac) { for (const f of files) fs.rmSync(f, { force: true }); return; } for (let i = 0; i < files.length; i += 100) await toTrash(files.slice(i, i + 100)); }
// every folder a channel uses or has used
function folders(videoDir, cfg) { let old = []; try { old = fs.readdirSync(videoDir, { withFileTypes: true }).filter((e) => e.isDirectory() && /^Channel \d+$/.test(e.name)).map((e) => e.name); } catch {} return [...new Set(['', ...cfg.channels.map((c) => c.folder), ...old])].map((f) => path.join(videoDir, f)); }
const everything = (videoDir, cfg) => folders(videoDir, cfg).flatMap(videosIn);
function wipe({ videoDir, dataDir, cfg }) {
  const all = folders(videoDir, cfg); for (const f of all.flatMap(videosIn)) fs.rmSync(f, { force: true });
  for (const d of all) { try { for (const n of fs.readdirSync(d)) if (/^\..*\.part$/.test(n)) fs.rmSync(path.join(d, n), { force: true }); } catch {} if (path.resolve(d) !== path.resolve(videoDir)) tidy(d); }
  for (const n of fs.readdirSync(dataDir)) if (/^(settings\.json|config\.json)|^off-air-|^brand\.png|^accounts\.json|^(health|ads|crashes|watching)\.json|^import-|^export-|^public$|^update-/.test(n)) fs.rmSync(path.join(dataDir, n), { recursive: true, force: true });
}
module.exports = { videosIn, count, tidy, takeAway, everything, wipe };
