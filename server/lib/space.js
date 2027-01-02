'use strict';
// How much room is left. macOS keeps things it can clear whenever room is needed (old snapshots, files that are also in iCloud), and the
// number in Finder and System Settings counts that as available. So does this one, by asking macOS. Without an answer: what is empty now.
const fs = require('fs'), { execFile } = require('child_process');
const ASK = "ObjC.import('Foundation'); function run(a) { const k = 'NSURLVolumeAvailableCapacityForImportantUsageKey', v = $.NSURL.fileURLWithPath(a[0]).resourceValuesForKeysError($([k]), null); return String(ObjC.unwrap(v.objectForKey(k))); }";
class Space {
  constructor(dir) { this.dir = dir; this.at = 0; this.said = 0; }
  ask() { this.at = Date.now(); return new Promise((ok) => execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', ASK, this.dir], { timeout: 20000 }, (e, o) => { const n = Number(String(o || '').trim()); this.said = !e && Number.isFinite(n) && n > 0 ? n : 0; ok(this.said); })); }
  // Bytes, or null. macOS is asked at most every five minutes, and the answer never goes below what is empty
  get free() {
    if (process.platform === 'darwin' && Date.now() - this.at > 300000) this.ask(); let f; try { f = fs.statfsSync(this.dir); } catch { return null; }
    return Math.max(f.bavail * f.bsize, Math.min(this.said, f.blocks * f.bsize));
  }
}
module.exports = { Space };
