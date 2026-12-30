'use strict';
// Scores from ESPN's public scoreboard feeds. No account needed. These feeds are unofficial, so if one
// stops answering its games drop off the ticker and the video carries on.
const BASE = process.env.SCORES_BASE || 'https://site.api.espn.com/apis/site/v2/sports';
const FEEDS = {
  nfl: [['', 'football/nfl']], nhl: [['', 'hockey/nhl']], mls: [['', 'soccer/usa.1']],
  lacrosse: [['nll', 'lacrosse/nll'], ['pll', 'lacrosse/pll'], ['college', 'lacrosse/mens-college-lacrosse']]
};
const LABEL = { nfl: 'NFL', nhl: 'NHL', mls: 'MLS', lacrosse: 'Lacrosse' };

function read(json, now = Date.now()) {
  const out = [];
  for (const e of json.events || []) {
    const c = e.competitions && e.competitions[0], t = c && c.status && c.status.type || e.status && e.status.type; if (!c || !t) continue;
    const side = (s) => (c.competitors || []).find((x) => x.homeAway === s), a = side('away'), h = side('home'); if (!a || !h) continue;
    const nm = (x) => x.team.abbreviation || x.team.shortDisplayName || x.team.displayName, at = Date.parse(e.date);
    const kind = t.state === 'in' ? 'live' : t.state === 'post' ? 'final' : 'next';
    // out of season the feeds keep returning the last game played, so ignore anything old or far away
    if (kind === 'final' && now - at > 36 * 3600e3) continue;
    if (kind === 'next' && (at - now > 7 * 86400e3 || now - at > 12 * 3600e3)) continue;
    if (kind === 'next') {
      const d = new Date(at), today = d.toDateString() === new Date(now).toDateString();
      out.push({ kind, at, away: nm(a), home: 'at ' + nm(h), when: d.toLocaleString('en-US', { ...(today ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' }) });
    } else out.push({ kind, at, away: `${nm(a)} ${a.score}`, home: `${nm(h)} ${h.score}`, when: t.shortDetail || t.detail || (kind === 'live' ? 'Live' : 'Final') });
  }
  const rank = { live: 0, next: 1, final: 2 };
  return out.sort((x, y) => rank[x.kind] - rank[y.kind] || x.at - y.at);
}

class Scores {
  constructor(channels, onChange) { this.channels = channels; this.onChange = onChange; this.data = {}; this.status = {}; this.loop(); }
  paths(c) { return c.sports.filter((s) => s.on).flatMap((s) => FEEDS[s.id].filter(([k]) => !k || c.lacrosse[k]).map(([, p]) => p)); }
  async loop() { await this.refresh(); this.t = setTimeout(() => this.loop(), 30000); }
  async refresh() {
    const want = new Set(this.channels().filter((c) => c.tickerOn).flatMap((c) => this.paths(c)));
    await Promise.all([...want].map(async (p) => {
      try {
        const r = await fetch(`${BASE}/${p}/scoreboard`, { signal: AbortSignal.timeout(10000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        this.data[p] = { games: read(await r.json()), at: Date.now() }; this.status[p] = 'ok';
      } catch { this.status[p] = 'error'; if (this.data[p] && Date.now() - this.data[p].at > 300000) delete this.data[p]; }
    }));
    this.onChange();
  }
  groups(c) { return c.sports.filter((s) => s.on).map((s) => ({ name: LABEL[s.id], games: FEEDS[s.id].filter(([k]) => !k || c.lacrosse[k]).flatMap(([, p]) => (this.data[p] || { games: [] }).games).filter((g) => s[g.kind]) })); }
  summary(c) {
    const paths = this.paths(c), games = this.groups(c).reduce((a, g) => a + g.games.length, 0), bad = paths.filter((p) => this.status[p] === 'error').length;
    return { games, state: !paths.length ? 'none' : paths.every((p) => !this.status[p]) ? 'loading' : bad === paths.length ? 'down' : bad ? 'partly' : 'ok' };
  }
}
module.exports = { Scores, read, LABEL };
