// Live puzzle data for the Puzzle Ledger.
// Chess.com: full daily history from Chess.com's stats service.
// Lichess: current totals/ratings and recent daily activity live; older daily history
// comes from _seed.json (Lichess blocks rating history for servers).
const SEED = require('./_seed.json');

const ACCOUNTS = [
  { p: 'lichess', u: 'bholdchill' },
  { p: 'lichess', u: 'd1ovoo' },
  { p: 'lichess', u: 'bholddd' },
  { p: 'lichess', u: 'bholdd' },
  { p: 'chess.com', u: 'bholdd021', id: '8a67db06-bbfb-11f0-9765-15e26a676462' },
  { p: 'chess.com', u: 'beholdmypawn', id: '4d37b71c-cfe8-11ed-b4de-e767fc6a5b53' },
  { p: 'chess.com', u: 'xrmgh2378f3490tvp245yvu25' },
  { p: 'chess.com', u: 'bholddd', id: '49691490-0d8b-11f0-afb4-938ecac0b3ad' },
  { p: 'chess.com', u: 'kartodromodeodivelas' },
];

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const get = async (url, opt = {}) => {
  const r = await fetch(url, { ...opt, headers: { 'user-agent': UA, accept: 'application/json', ...(opt.headers || {}) }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r.json();
};
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

async function lichess(a) {
  const seed = SEED.lichess[a.u] || { days: {}, peak: 0 };
  const [user, act] = await Promise.all([
    get('https://lichess.org/api/user/' + a.u),
    get('https://lichess.org/api/user/' + a.u + '/activity').catch(() => []),
  ]);
  const pz = (user.perfs && user.perfs.puzzle) || { games: 0, rating: 0 };
  const days = { ...seed.days };
  let peak = Math.max(seed.peak || 0, pz.rating || 0), latest = null;
  for (const e of act) {
    if (!e.puzzles) continue;
    const s = e.puzzles.score, d = isoDay(e.interval.start);
    days[d] = (s.win || 0) + (s.loss || 0);
    if (s.rp) peak = Math.max(peak, s.rp.after || 0, s.rp.before || 0);
    if (!latest || d > latest) latest = d;
  }
  // keep the day-by-day sum equal to the real total
  let sum = Object.values(days).reduce((x, y) => x + y, 0);
  const diff = (pz.games || 0) - sum;
  if (diff !== 0) {
    const k = latest || Object.keys(days).sort().pop() || isoDay(Date.now());
    days[k] = Math.max(0, (days[k] || 0) + diff);
  }
  return { r: pz.rating, pk: peak, prov: !!pz.prov, n: pz.games || 0, days };
}

async function chesscom(a) {
  let id = a.id;
  if (!id) id = (await get('https://www.chess.com/callback/user/popup/' + a.u)).uuid;
  const j = await get('https://www.chess.com/service/stats/chesscom.stats.v1.StatsService/GetPuzzlesStats', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-client-version': 'Web1_0' },
    body: JSON.stringify({ playerId: id, timeWindow: 'TIME_WINDOW_ALL_TIME' }),
  });
  const ps = j.puzzlesStats || {};
  const days = {};
  for (const d of ps.historicalPuzzleStats || []) if (d.totalAttempts) days[d.timestamp.slice(0, 10)] = (days[d.timestamp.slice(0, 10)] || 0) + d.totalAttempts;
  return { r: (j.puzzlesRating || {}).rating || 0, pk: ps.highestRating || 0, prov: false, n: ps.totalPuzzleCount || 0, days };
}

module.exports = async (req, res) => {
  const errors = [];
  const results = await Promise.all(ACCOUNTS.map(async a => {
    try {
      return { ...a, ...(a.p === 'lichess' ? await lichess(a) : await chesscom(a)), live: true };
    } catch (e) {
      errors.push(a.p + ':' + a.u);
      const s = (SEED[a.p] || {})[a.u] || { days: {}, rating: 0, peak: 0, n: 0 };
      return { ...a, r: s.rating, pk: s.peak, prov: !!s.prov, n: s.n, days: s.days, live: false };
    }
  }));
  const byDay = {};
  const accounts = results.map(a => {
    const ds = Object.keys(a.days).filter(d => a.days[d] > 0).sort();
    for (const d of ds) { byDay[d] = byDay[d] || [0, 0]; byDay[d][a.p === 'chess.com' ? 0 : 1] += a.days[d]; }
    return {
      p: a.p, u: a.u, r: a.r, pk: Math.max(a.pk, a.r), prov: a.prov, n: a.n, live: a.live,
      first: ds[0] || null, last: ds[ds.length - 1] || null,
      url: a.p === 'lichess' ? 'https://lichess.org/@/' + a.u : 'https://www.chess.com/member/' + a.u,
    };
  }).sort((x, y) => y.n - x.n);
  let c = 0, l = 0;
  const series = Object.keys(byDay).sort().map(d => { c += byDay[d][0]; l += byDay[d][1]; return [d, c, l, byDay[d][0] + byDay[d][1]]; });
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
  res.end(JSON.stringify({ updatedAt: new Date().toISOString(), accounts, series, errors }));
};
