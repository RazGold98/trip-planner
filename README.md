# Planner Trip

Hotel-centered trip planner (website + Telegram bot).

**Status: Stage 1 done** — accounts and login (API + website). See [CHANGELOG.md](CHANGELOG.md) for what was built in each stage.

- `apps/api` — NestJS + TypeScript API (MongoDB, JWT auth)
- `apps/web` — React + Vite + TypeScript web app
- `docs/` — project documentation

Copy `.env.example` to `.env` and fill in the values locally. Never commit `.env`.

The web app has its own `apps/web/.env.example`. Its optional `VITE_GOOGLE_MAPS_BROWSER_KEY`
is the browser key for the trip page's day map (Maps JavaScript API only, restricted to HTTP
referrers). Put it in `apps/web/.env.local`; without it the map card is not shown.
