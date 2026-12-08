# Puzzle Ledger

Live dashboard of my chess puzzle stats across Chess.com and Lichess.

- `index.html` — the page (fetches `/api/data` on load, falls back to a saved snapshot)
- `api/data.js` — Vercel function that pulls current puzzle stats from Chess.com and Lichess
- `api/_seed.json` — older Lichess day-by-day history (Lichess blocks rating history for servers)
