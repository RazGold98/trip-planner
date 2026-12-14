# Trip Planner

[![CI](https://github.com/RazGold98/trip-planner/actions/workflows/ci.yml/badge.svg)](https://github.com/RazGold98/trip-planner/actions/workflows/ci.yml)

https://trip-planner-phi-eight.vercel.app/

A hotel-centered trip planner: pick your hotel, get real attractions around it from Google Maps, and build a day-by-day schedule.
It comes with a Telegram trip-guide bot whose AI agent answers questions about the trip and proposes schedule changes, and applies them only after you approve.

Demo video: TODO_VIDEO_URL

**Live demo:** https://trip-planner-phi-eight.vercel.app. The API runs on a free tier, so the first request after a quiet period can take about a minute to wake up.

## Features

- **Hotel-centered attraction bank** with a radius filter (1–10 km) and category chips
- **Destination autocomplete** with typo tolerance, backed by Google city suggestions
- **One-click schedule generator** ("בנה לי לוז") that fills the trip's days, with a re-roll option
- **Day map** with the hotel and numbered stops for the selected day
- **Edit the schedule by chat in Telegram**: the agent proposes a change, you tap approve
- **Hebrew RTL UI**

## Screenshots

|                                                                                   |                                                                              |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Landing page](docs/screenshots/01-landing.jpg)                                  | ![My trips](docs/screenshots/02-my-trips.jpg)                                |
| The landing page: "a trip that starts at the hotel".                              | "My trips": one card per trip with destination, dates and hotel.             |
| ![Trip page with day map](docs/screenshots/03-trip-day-map.jpg)                   | ![Place details](docs/screenshots/04-place-details.jpg)                      |
| A trip page: the schedule panel and the day map with numbered stops.              | Place details: Google photos, rating, distance from the hotel, "add to day". |
| ![Built schedule](docs/screenshots/05-built-schedule.jpg)                         |                                                                              |
| A generated schedule, with re-roll / cancel and time blocks (arrival, rest, nap). |                                                                              |

## Architecture

![Architecture](docs/architecture.png)

- **Web app**: React 19 + Vite + TypeScript, hosted on Vercel. The browser talks only to Vercel, which forwards `/api/*` to the API (one origin, no CORS).
- **API**: NestJS + TypeScript on Render, with modules for auth, trips, places, schedules, the schedule generator, destinations and the Telegram agent.
- **Database**: MongoDB Atlas (users, trips, schedules, agent proposals, short-lived caches).
- **Google Places and Maps**: hotel and destination autocomplete, nearby attractions, place details and photos (server key), and the day map (Maps JavaScript API, separate browser key).
- **OpenRouter**: the LLM behind the Telegram agent, using tool calling.
- **Telegram**: the bot receives updates through a webhook protected by a secret header.
- **Photos**: destination photos come from Wikipedia / Wikimedia Commons (free licenses, with credits shown); the app's own background photos are from Pexels.

## Engineering notes

- **Daily request caps per external provider**: Google (shared cap plus separate caps for details, photos, search, autocomplete and resolve), the LLM (overall, plus a separate one for the bot), and a per-user daily cap on the Telegram agent. Caps are kept in memory and reset when the service restarts.
- **Limited caching of Google data**: schedules store only Google place IDs and the user's own choices (day, order, time, note). Place details, photos and search results live in in-memory caches for minutes, and the hotel's coordinates are cached in MongoDB with a 25-day TTL.
- **Approval before write**: the bot's agent can read the trip but its write tools only create proposals. A change is saved only after the user taps approve, within 15 minutes, and only if the schedule version has not changed since the proposal was made.
- **Automated tests**: 1,358 tests that run without network access (fake Google, LLM and Telegram providers, in-memory MongoDB):
  - API: 1,140 tests in 62 suites (Jest, unit and e2e)
  - Web: 218 tests in 45 suites (`node:test`)

## Known limitations

- **Opening hours are not fetched when the schedule is generated.** The generator only checks hours that the server already has in its short-lived cache (from place cards opened recently), so most generated stops are not checked against opening hours.
- **The bot uses a single time zone** (`TELEGRAM_DEFAULT_TIMEZONE`, default Asia/Jerusalem) for /today, /tomorrow and its daily limits, not the destination's time zone.
- **Free-tier cold starts**: the Render API sleeps when idle, so the first request can take up to a minute.
- **Google Maps runs on a trial billing account**, so the live demo depends on that trial and on the daily caps above.

## Repository layout

- `apps/api`: NestJS + TypeScript API (MongoDB, JWT auth)
- `apps/web`: React + Vite + TypeScript web app
- `docs/`: project documentation and images

See [CHANGELOG.md](CHANGELOG.md) for what was built in each stage.

## Run locally

Requires Node 24 (see `.nvmrc`) and a MongoDB connection string.

```sh
npm ci
cp .env.example .env              # fill in the values locally; never commit .env
npm run start:dev -w @trip-planner/api   # API on http://localhost:3000
npm run dev -w @trip-planner/web         # web app on http://localhost:5173
```

The Vite dev server forwards `/api/*` to the API (`VITE_API_URL`, default `http://localhost:3000`).

The web app has its own `apps/web/.env.example`. Its optional `VITE_GOOGLE_MAPS_BROWSER_KEY` is the browser key for the trip page's day map (Maps JavaScript API only, restricted to HTTP referrers). Put it in `apps/web/.env.local`; without it the map card is not shown.

`PLACES_PROVIDER=fake` and `LLM_PROVIDER=fake` let you run without Google or OpenRouter keys.

## Run tests

```sh
npm run check   # Prettier, ESLint, type checks, then the API and web tests
```

The same command runs in CI on every push and pull request to `main`.

## Environment variables

Names only. See `.env.example` and [DEPLOY.md](DEPLOY.md) for what each one does and its default.

- **Server**: `NODE_ENV`, `PORT`, `MONGODB_URI`, `JWT_SECRET`, `CORS_ORIGINS`, `ALLOW_REGISTRATION`, `AUTH_RATE_LIMIT_PER_MINUTE`, `TRUST_PROXY_HOPS`
- **Google**: `PLACES_PROVIDER`, `GOOGLE_MAPS_SERVER_KEY`, `GOOGLE_MAX_REQUESTS_PER_DAY`, `GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS`, `GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY`, `GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY`, `GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY`, `GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY`, `GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY`, `GOOGLE_MAPS_BROWSER_KEY`
- **Timeline thumbnails** (off by default): `TIMELINE_PLACE_PHOTOS` (`off` or `on`), `WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY` (default 300) and `GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY` (default 30). Wikimedia first: for sights, museums, history, architecture, nature, viewpoints and markets (not restaurants, cafés, bars, shops or spas), and only with `DESTINATION_IMAGES=wikimedia`, the server looks for a Wikidata item within 200 m whose name matches the place, and uses its own image (P18) when it is freely licensed; the answer (photo or "none") is stored per Google place ID in `place_photos` (nothing from Google is stored; "none" is checked again after 30 days, a photo after 180 days). At most 2 lookups at a time, 3 s each; a failed lookup is tried again later. Otherwise Google: a photos-only Place Details call (Essentials IDs Only) plus one 240px Place Details Photos image, kept in memory for 5 minutes only. The photo's credit is shown with it (Wikimedia: author and license). `PLACES_PROVIDER=fake` never returns a photo and makes no calls.
- **LLM**: `LLM_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `LLM_MAX_REQUESTS_PER_DAY`, `LLM_BOT_MAX_REQUESTS_PER_DAY`, `LLM_TIMEOUT_MS`, `LLM_MAX_OUTPUT_TOKENS`, `LLM_REASONING_EFFORT`
- **Destination photos**: `DESTINATION_IMAGES`, `DESTINATION_IMAGES_CONTACT`
- **Telegram** (optional; set all three of the first or none): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_DEFAULT_TIMEZONE`
- **Web app** (`apps/web`): `VITE_API_URL`, `VITE_GOOGLE_MAPS_BROWSER_KEY`

## Deploy

Render (API), Vercel (web app) and MongoDB Atlas, plus the Telegram webhook setup: see [DEPLOY.md](DEPLOY.md).
