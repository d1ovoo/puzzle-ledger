// Live puzzle data for the Puzzle Ledger.
// Chess.com: full daily history from Chess.com's stats service.
// Lichess: current totals/ratings and recent daily activity live; older daily history
// comes from _seed.json (Lichess blocks rating history for servers).
const SEED = require('./_seed.json');
const GSEED = require('./_games.json');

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
  return { r: pz.rating, pk: peak, prov: !!pz.prov, n: pz.games || 0, days, user, country: (user.profile || {}).flag || (user.profile || {}).country || null };
}

async function chesscom(a) {
  const pop = await get('https://www.chess.com/callback/user/popup/' + a.u).catch(() => ({}));
  const id = a.id || pop.uuid;
  const j = await get('https://www.chess.com/service/stats/chesscom.stats.v1.StatsService/GetPuzzlesStats', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-client-version': 'Web1_0' },
    body: JSON.stringify({ playerId: id, timeWindow: 'TIME_WINDOW_ALL_TIME' }),
  });
  const ps = j.puzzlesStats || {};
  const days = {};
  for (const d of ps.historicalPuzzleStats || []) if (d.totalAttempts) days[d.timestamp.slice(0, 10)] = (days[d.timestamp.slice(0, 10)] || 0) + d.totalAttempts;
  return { r: (j.puzzlesRating || {}).rating || 0, pk: ps.highestRating || 0, prov: false, n: ps.totalPuzzleCount || 0, days, country: pop.countryName || null };
}


/* ---------- games ---------- */
const CC_KEY = { chess: 'daily', rapid: 'rapid', lightning: 'blitz', bullet: 'bullet' };
const LI_TC = { ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily' };

async function lichessGames(a, user) {
  const seed = GSEED.lichess[a.u] || { last: 0, g: [] };
  const list = seed.g.slice();
  const r = await fetch('https://lichess.org/api/games/user/' + a.u + '?moves=false&opening=false&clocks=false&evals=false&finished=true&since=' + (seed.last + 1), {
    headers: { 'user-agent': UA, accept: 'application/x-ndjson' }, signal: AbortSignal.timeout(8000) });
  if (r.ok) {
    for (const line of (await r.text()).split('\n')) {
      if (!line.trim()) continue;
      const g = JSON.parse(line);
      const me = ((g.players.white || {}).user || {}).id === a.u.toLowerCase() ? 'white' : 'black';
      list.push([isoDay(g.createdAt), !g.winner ? 'd' : g.winner === me ? 'w' : 'l', LI_TC[g.speed] || g.speed]);
    }
  }
  const tcs = {};
  for (const [, res, tc] of list) { const t = tcs[tc] = tcs[tc] || { n: 0, w: 0, d: 0, l: 0 }; t.n++; t[res]++; }
  const perfs = (user && user.perfs) || {};
  await Promise.all(Object.keys(tcs).map(async tc => {
    const key = { bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'correspondence' }[tc];
    const p = perfs[key];
    if (p) { tcs[tc].r = p.rating; tcs[tc].prov = !!p.prov; }
    try { const ps = await get('https://lichess.org/api/user/' + a.u + '/perf/' + key); tcs[tc].pk = ((ps.stat || {}).highest || {}).int || p && p.rating; }
    catch (e) { tcs[tc].pk = p && p.rating; }
  }));
  return { list, tcs };
}

async function chesscomGames(a) {
  const seed = GSEED['chess.com'][a.u] || { g: [], tc: {} };
  const list = seed.g.slice();
  const tcs = {};
  for (const [tc, [n, w, d, l]] of Object.entries(seed.tc || {})) tcs[tc] = { n, w, d, l };
  const j = await get('https://www.chess.com/callback/member/stats/' + a.u);
  for (const s of j.stats || []) {
    const tc = CC_KEY[s.key]; if (!tc) continue;
    const st = s.stats || {}, t = tcs[tc] = tcs[tc] || { n: 0, w: 0, d: 0, l: 0 };
    t.r = st.rating; t.pk = st.highest_rating;
    const n = st.total_game_count || 0;
    if (n > t.n) { // new games since the saved history: date them on the latest game day
      const day = st.last_date ? String(st.last_date).slice(0, 10) : isoDay(Date.now());
      const add = { w: Math.max(0, (st.total_win_count || 0) - t.w), d: Math.max(0, (st.total_draw_count || 0) - t.d), l: Math.max(0, (st.total_loss_count || 0) - t.l) };
      for (const k of ['w', 'd', 'l']) for (let i = 0; i < add[k]; i++) list.push([day, k, tc]);
      t.n = n; t.w = st.total_win_count || 0; t.d = st.total_draw_count || 0; t.l = st.total_loss_count || 0;
    }
  }
  return { list, tcs };
}

module.exports = async (req, res) => {
  const errors = [];
  const results = await Promise.all(ACCOUNTS.map(async a => {
    try {
      const pz = a.p === 'lichess' ? await lichess(a) : await chesscom(a);
      let gm = null;
      try { gm = a.p === 'lichess' ? await lichessGames(a, pz.user) : await chesscomGames(a); } catch (e) { errors.push('games ' + a.p + ':' + a.u); }
      delete pz.user;
      return { ...a, ...pz, gm, live: true };
    } catch (e) {
      errors.push(a.p + ':' + a.u);
      const s = (SEED[a.p] || {})[a.u] || { days: {}, rating: 0, peak: 0, n: 0 };
      return { ...a, r: s.rating, pk: s.peak, prov: !!s.prov, n: s.n, days: s.days, gm: null, live: false };
    }
  }));
  const byDay = {};
  const accounts = results.map(a => {
    const ds = Object.keys(a.days).filter(d => a.days[d] > 0).sort();
    for (const d of ds) { byDay[d] = byDay[d] || [0, 0]; byDay[d][a.p === 'chess.com' ? 0 : 1] += a.days[d]; }
    return {
      p: a.p, u: a.u, r: a.r, pk: Math.max(a.pk, a.r), prov: a.prov, n: a.n, live: a.live, country: a.country || null,
      first: ds[0] || null, last: ds[ds.length - 1] || null,
      url: a.p === 'lichess' ? 'https://lichess.org/@/' + a.u : 'https://www.chess.com/member/' + a.u,
    };
  }).sort((x, y) => y.n - x.n);
  let c = 0, l = 0;
  const series = Object.keys(byDay).sort().map(d => { c += byDay[d][0]; l += byDay[d][1]; return [d, c, l, byDay[d][0] + byDay[d][1]]; });
  // games: fall back to the saved game lists when an account could not be reached
  const gByDay = {};
  const gAccounts = results.map(a => {
    let gm = a.gm;
    if (!gm) {
      const sd = (GSEED[a.p] || {})[a.u] || { g: [] }, tcs = {};
      for (const [, res, tc] of sd.g) { const t = tcs[tc] = tcs[tc] || { n: 0, w: 0, d: 0, l: 0 }; t.n++; t[res]++; }
      gm = { list: sd.g, tcs };
    }
    const tot = { n: 0, w: 0, d: 0, l: 0 };
    for (const t of Object.values(gm.tcs)) for (const k in tot) tot[k] += t[k] || 0;
    for (const [d] of gm.list) { gByDay[d] = gByDay[d] || [0, 0]; gByDay[d][a.p === 'chess.com' ? 0 : 1]++; }
    const ds = gm.list.map(x => x[0]).sort();
    const rated = Object.entries(gm.tcs).filter(([, t]) => t.r);
    const main = rated.sort((x, y) => y[1].n - x[1].n)[0];
    for (const t of Object.values(gm.tcs)) { if (t.r && t.pk) t.pk = Math.max(t.pk, t.r); if (t.prov && t.pk === 1500 && t.r === 1500) t.pk = null; }
    const peak = Object.entries(gm.tcs).filter(([, t]) => t.pk).sort((x, y) => y[1].pk - x[1].pk)[0];
    return {
      p: a.p, u: a.u, ...tot, tcs: gm.tcs,
      r: main ? main[1].r : null, rtc: main ? main[0] : null, prov: main ? !!main[1].prov : false,
      pk: peak ? peak[1].pk : null, pktc: peak ? peak[0] : null,
      first: ds[0] || null, last: ds[ds.length - 1] || null,
      url: a.p === 'lichess' ? 'https://lichess.org/@/' + a.u : 'https://www.chess.com/member/' + a.u,
    };
  }).sort((x, y) => y.n - x.n);
  let gc = 0, gl = 0;
  const gSeries = Object.keys(gByDay).sort().map(d => { gc += gByDay[d][0]; gl += gByDay[d][1]; return [d, gc, gl, gByDay[d][0] + gByDay[d][1]]; });
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'public, s-maxage=120, stale-while-revalidate=600');
  res.end(JSON.stringify({ updatedAt: new Date().toISOString(), accounts, series, games: { accounts: gAccounts, series: gSeries }, errors }));
};
