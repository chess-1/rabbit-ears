'use strict';
// Checks your GitHub for a newer version, tests it, swaps it in and restarts. If the new version won't start,
// start.sh puts the old one back.
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const APP = path.join(__dirname, '..'), API = process.env.UPDATE_API || 'https://api.github.com';
const VERSION = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
const run = (cmd, args, cwd, ms) => new Promise((ok, no) => execFile(cmd, args, { cwd, timeout: ms, maxBuffer: 1e7 }, (e, out, err) => e ? no(new Error((err || e.message).trim().split('\n').slice(-3).join(' '))) : ok(out)));
const parts = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v)); return m ? m.slice(1).map(Number) : null; };
const newer = (a, b) => { a = parts(a); b = parts(b); if (!a || !b) return false; for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
const validRepo = (r) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/.test(r) && !/\/\.{1,2}$/.test(r);

class Problem extends Error {}
class Updater {
  constructor({ cfg, dataDir, onRestart }) {
    Object.assign(this, { cfg, dataDir, onRestart, step: 'idle', found: null, message: '', checkedAt: 0 });
    // what happened last time, left behind by start.sh
    const f = path.join(APP, '.update-failed');
    if (fs.existsSync(f)) { this.message = `Version ${fs.readFileSync(f, 'utf8').trim()} would not start, so the previous version is back.`; fs.rmSync(f, { force: true }); }
    const p = path.join(APP, '.update-pending');
    if (fs.existsSync(p)) this.pending = setTimeout(() => { fs.rmSync(p, { force: true }); this.message = `Updated to version ${VERSION}.`; }, 6000);
  }
  async get(url, accept) {
    const h = { Accept: accept, 'User-Agent': 'rabbit-ears', 'X-GitHub-Api-Version': '2022-11-28' }; if (this.cfg.updateToken) h.Authorization = 'Bearer ' + this.cfg.updateToken;
    let r; try { r = await fetch(`${API}/repos/${this.cfg.updateRepo}/${url}`, { headers: h, signal: AbortSignal.timeout(60000) }); } catch { throw new Problem('GitHub can\'t be reached right now.'); }
    if (r.ok) return r;
    if (r.status === 401) throw new Problem('GitHub did not accept the access token.');
    if (r.status === 404 || r.status === 409) throw new Problem(this.cfg.updateToken ? 'That GitHub project was not found, or the token can\'t read it.' : 'That GitHub project was not found. If it is private, add a read-only token.');
    if (r.status === 403 || r.status === 429) throw new Problem('GitHub is asking us to slow down. Try again in an hour.');
    throw new Problem(`GitHub answered with an error (${r.status}).`);
  }
  async check() {
    if (this.step !== 'idle') return; this.step = 'checking'; this.message = '';
    try {
      // pin everything to one commit, so what we check is exactly what we install
      const sha = (await (await this.get('commits/main', 'application/vnd.github.sha')).text()).trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) throw new Problem('GitHub sent something unexpected.');
      const raw = 'application/vnd.github.raw+json', pkg = JSON.parse(await (await this.get(`contents/server/package.json?ref=${sha}`, raw)).text());
      if (pkg.name !== 'rabbit-ears' || !parts(pkg.version)) throw new Problem('That GitHub project is not Rabbit Ears.');
      let notes = ''; try { const t = await (await this.get(`contents/CHANGELOG.md?ref=${sha}`, raw)).text(); notes = (t.split(/^## /m).find((s) => s.startsWith(pkg.version)) || '').split('\n').slice(1).map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 8).join('\n').slice(0, 1200); } catch {}
      this.found = newer(pkg.version, VERSION) ? { version: pkg.version, sha, notes } : null;
      this.checkedAt = Date.now(); this.message = this.found ? '' : 'You have the latest version.';
    } catch (e) { this.message = e instanceof Problem ? e.message : 'The check did not work. Try again later.'; if (!(e instanceof Problem)) console.error(e); }
    this.step = 'idle';
  }
  blocked() {
    if (process.env.HC_LAUNCHER !== '1') return 'Updates need the server to be started with start.sh.';
    if (fs.existsSync(path.join(APP, '.git')) || fs.existsSync(path.join(APP, '..', '.git'))) return 'This copy is a Git folder. Update it with git pull instead.';
    return '';
  }
  async install() {
    if (this.step !== 'idle' || !this.found) return;
    const why = this.blocked(); if (why) { this.message = why; return; }
    const { version, sha } = this.found, next = APP + '.next', work = fs.mkdtempSync(path.join(this.dataDir, 'update-'));
    try {
      this.message = ''; this.step = 'downloading';
      const tgz = path.join(work, 'a.tgz'), un = path.join(work, 'files'); fs.writeFileSync(tgz, Buffer.from(await (await this.get(`tarball/${sha}`, 'application/vnd.github+json')).arrayBuffer())); fs.mkdirSync(un);
      await run('tar', ['-xzf', tgz, '-C', un, '--strip-components', '1'], work, 60000);
      const src = path.join(un, 'server'); let v; try { v = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')).version; } catch {}
      if (v !== version || !fs.existsSync(path.join(src, 'server.js')) || !fs.existsSync(path.join(src, 'start.sh'))) throw new Problem('The download was not complete. Nothing was changed.');
      fs.rmSync(next, { recursive: true, force: true }); fs.cpSync(src, next, { recursive: true });
      this.step = 'preparing';
      await run('npm', ['ci', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund'], next, 300000).catch((e) => { console.error(e); throw new Problem('The new version\'s parts could not be downloaded. Nothing was changed.'); });
      await run(process.execPath, ['server.js', '--self-test'], next, 60000).catch((e) => { console.error(e); throw new Problem(`Version ${version} did not pass its check. Nothing was changed.`); });
      this.step = 'restarting'; fs.writeFileSync(path.join(next, '.update-pending'), version);
      const old = APP + '.previous'; fs.rmSync(old, { recursive: true, force: true }); fs.renameSync(APP, old);
      try { fs.renameSync(next, APP); } catch (e) { fs.renameSync(old, APP); throw e; }
      fs.rmSync(work, { recursive: true, force: true }); this.onRestart(); return;
    } catch (e) { this.message = e instanceof Problem ? e.message : 'The update did not work. Nothing was changed.'; if (!(e instanceof Problem)) console.error(e); }
    fs.rmSync(work, { recursive: true, force: true }); fs.rmSync(next, { recursive: true, force: true }); this.step = 'idle';
  }
  state() { return { version: VERSION, step: this.step, found: this.found && { version: this.found.version, notes: this.found.notes }, message: this.message, repo: this.cfg.updateRepo, hasToken: !!this.cfg.updateToken }; }
}
module.exports = { Updater, validRepo, newer, VERSION };
