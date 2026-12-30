'use strict';
// Runs a real copy of the server against a stand-in GitHub and updates it three ways: good, broken, and crashing.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hc-up-'))), app = d + '/rabbit-ears', C = 18091;
let bad = 0; const check = (n, ok, more = '') => { console.log((ok ? 'PASS  ' : 'FAIL  ') + n + (ok ? '' : '  -> ' + more)); if (!ok) bad++; };
const state = async () => (await fetch(`http://localhost:${C}/api/state`)).json();
const act = async (type, more = {}) => { const r = await fetch(`http://localhost:${C}/api/action`, { method: 'POST', headers: { 'X-Rabbit-Ears': '1' }, body: JSON.stringify({ type, ...more }) }); return { code: r.status, ...(await r.json()) }; };
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { const s = await state(); if (f(s)) return s; } catch {} await wait(150); } return null; };
const copy = (to) => fs.cpSync(path.join(__dirname, '..'), to, { recursive: true, filter: (f) => !f.includes('node_modules') });
const now = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'))).version;
let gh; const auth = [];
function release(version, change) {
  const w = d + '/gh', top = w + '/chess-1-rabbit-ears-abc'; fs.rmSync(w, { recursive: true, force: true }); fs.mkdirSync(top, { recursive: true }); copy(top + '/server');
  const pj = top + '/server/package.json', p = JSON.parse(fs.readFileSync(pj)); p.version = version; fs.writeFileSync(pj, JSON.stringify(p)); if (change) change(top + '/server');
  execFileSync('tar', ['-czf', w + '/t.tgz', '-C', w, path.basename(top)]); gh = { sha: String(version).replace(/\D/g, '').padEnd(40, 'a').slice(0, 40), pkg: fs.readFileSync(pj), log: `# Changes\n\n## ${version}\n- Something better\n\n## 0.0.1\n- Old\n`, tgz: fs.readFileSync(w + '/t.tgz') };
}
(async () => {
  copy(app); fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), app + '/node_modules'); fs.mkdirSync(d + '/v');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=640x360:r=30', '-t', '300', '-c:v', 'libx264', '-preset', 'ultrafast', d + '/v/long.mp4']);
  const srv = http.createServer((q, r) => { auth.push(q.headers.authorization); const u = q.url.replace('/repos/chess-1/rabbit-ears/', '');
    const b = !gh ? null : u === 'commits/main' ? gh.sha : u === `contents/server/package.json?ref=${gh.sha}` ? gh.pkg : u === `contents/CHANGELOG.md?ref=${gh.sha}` ? gh.log : u === `tarball/${gh.sha}` ? gh.tgz : null; r.statusCode = b ? 200 : 404; r.end(b || '{}'); }).listen(0); await wait(50);
  const p = spawn('bash', [app + '/start.sh'], { detached: true, stdio: ['ignore', 'ignore', 'ignore'], env: { ...process.env, NO_OPEN: '1', WATCH_PORT: 18090, CONTROL_PORT: C, RABBIT_EARS_DATA: d + '/data', RABBIT_EARS_VIDEOS: d + '/v', UPDATE_API: `http://127.0.0.1:${srv.address().port}`, SCORES_BASE: 'http://127.0.0.1:1' } });
  try {
    check('starts', !!await until((s) => s.playing && s.elapsed > 1, 20000));
    check('missing project is explained', /not found/.test((await act('updateCheck')).update.message));
    release(now); check('says when it is up to date', /latest/.test((await act('updateCheck')).update.message));
    release('0.0.9'); check('never goes backwards', !(await act('updateCheck')).update.found);
    release('9.0.0', (s) => fs.appendFileSync(s + '/server.js', '\nthis is not code'));
    let s = await act('updateCheck'); check('finds a new version with its notes', s.update.found && s.update.found.version === '9.0.0' && s.update.found.notes === 'Something better', JSON.stringify(s.update));
    check('does not interrupt a broadcast without asking', s.update.step === 'idle' && s.status === 'live');
    await act('updateInstall'); s = await until((x) => x.update.step === 'idle' && x.update.message, 90000); check('broken update is refused before anything changes', s && /did not pass/.test(s.update.message) && s.update.version === now && s.status === 'live', JSON.stringify(s && s.update));
    release('9.1.0', (x) => { const f = x + '/server.js', t = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, t.replace('const S = cfg.server', 'throw new Error("crash on start");\nconst S = cfg.server')); });
    await act('updateCheck'); await act('updateInstall'); s = await until((x) => /would not start/.test(x.update.message) && x.status === 'live', 90000); check('crashing update puts the old version back, on air again', s && s.update.version === now, JSON.stringify(s && s.update));
    release('9.2.0'); await act('updateFrom', { repo: 'https://github.com/chess-1/rabbit-ears.git', token: 'secret-token' }); await act('updateCheck'); check('token is used for a private project and never shown', auth.at(-1) === 'Bearer secret-token' && !JSON.stringify(await state()).includes('secret-token'));
    await until((x) => x.elapsed > 8, 15000); const at = (await state()).elapsed, t = Date.now(); await act('updateInstall'); s = await until((x) => x.update.version === '9.2.0' && x.status === 'live' && x.playing, 90000);
    check('good update installs itself', !!s); check('picks up the same video where it was', s && s.playing === 'long.mp4' && s.elapsed >= at - 1 && s.elapsed < at + 60, `${at} ${s && s.elapsed}`); console.log(`      took ${((Date.now() - t) / 1000).toFixed(0)} s in all`);
    s = await until((x) => /Updated to version 9.2.0/.test(x.update.message), 12000); check('says it worked and settings are kept', s && s.update.repo === 'chess-1/rabbit-ears' && s.update.hasToken && !fs.existsSync(app + '/.update-pending'));
    check('changing project forgets the token', !(await act('updateFrom', { repo: 'someone/else' })).update.hasToken); check('odd project names are refused', (await act('updateFrom', { repo: '../../x' })).code === 400);
  } catch (e) { check('test finished', false, e.stack); }
  try { process.kill(-p.pid, 'SIGTERM'); } catch {} srv.close(); await wait(800); fs.rmSync(d, { recursive: true, force: true }); console.log(bad ? `\n${bad} failed` : '\nAll passed'); process.exit(bad ? 1 : 0);
})();
