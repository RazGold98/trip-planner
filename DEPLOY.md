# Deploying Trip Planner

API on **Render**, web app on **Vercel**, database on **MongoDB Atlas**.
The browser only talks to Vercel: Vercel serves the web app and forwards `/api/*` to the
Render API, so the browser sees one origin and no CORS setup is needed.

```
browser ──► Vercel (web app, /api/* rewrite) ──► Render (NestJS API) ──► MongoDB Atlas
```

This file lists setting **names** only. Never commit or paste real values.

## 1. MongoDB Atlas

1. Create a cluster (the free M0 tier is enough to start).
2. **Database Access** → Add a database user just for this app:
   - Authentication: password (generate a long random one).
   - Privileges: _Specific privileges_ → `readWrite` on one database, e.g. `trip_planner`
     (not "Atlas admin", not "read and write to any database").
3. **Network Access** → Add an IP access list entry for Render:
   - Render's free web services have no fixed outbound IP, so most setups use
     `0.0.0.0/0` (allow from anywhere) and rely on the strong password.
   - On a paid Render plan you can list the service's outbound IPs instead
     (Render dashboard → your service → _Connect_ → _Outbound_).
4. **Connect** → _Drivers_ → copy the `mongodb+srv://` connection string, fill in the user
   and password, and put the database name in the path:
   `mongodb+srv://<user>:<password>@<cluster-host>/<database-name>?retryWrites=true&w=majority`.
   This whole string is the value of `MONGODB_URI`.

## 2. Render (API)

Create a **Web Service** from the GitHub repository.

| Setting           | Value                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Runtime           | Node                                                                                        |
| Root Directory    | _(leave empty: the repository root, where `package-lock.json` and the npm workspaces live)_ |
| Build Command     | `npm ci --include=dev && npm run build -w @trip-planner/api`                                |
| Start Command     | `npm run start:prod -w @trip-planner/api`                                                   |
| Health Check Path | `/health`                                                                                   |
| Node version      | 24 (read from `.nvmrc`; you can also set the env var `NODE_VERSION=24`)                     |

`--include=dev` matters: with `NODE_ENV=production` set, a plain `npm ci` skips
devDependencies, and the Nest CLI that builds the API is one of them.

The server listens on `PORT` (Render sets it) on `0.0.0.0`.

**Environment variables** (Render → _Environment_):

| Name                                       | Notes                                                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                 | `production`                                                                                                                                                                      |
| `MONGODB_URI`                              | the Atlas string from step 1                                                                                                                                                      |
| `JWT_SECRET`                               | at least 32 characters, e.g. from `openssl rand -base64 48`                                                                                                                       |
| `ALLOW_REGISTRATION`                       | `true` for the first deploy, then `false` (see step 4)                                                                                                                            |
| `PLACES_PROVIDER`                          | `google` (or `fake`)                                                                                                                                                              |
| `GOOGLE_MAPS_SERVER_KEY`                   | needed with `PLACES_PROVIDER=google`                                                                                                                                              |
| `GOOGLE_MAX_REQUESTS_PER_DAY`              | optional, default 150                                                                                                                                                             |
| `GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY`      | optional, default 30: place details per day (opened cards; the most expensive Google tier, Enterprise + Atmosphere). The old name `GOOGLE_HOURS_MAX_REQUESTS_PER_DAY` still works |
| `GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY`       | optional, default 80: place photos per day (billed separately as Place Details Photos)                                                                                            |
| `GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY`      | optional, default 40: names for saved schedule items the page could not find elsewhere (Place Details Pro)                                                                        |
| `GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY` | optional, default 60: searches from the bank's search box (one Text Search each, cached 10 minutes)                                                                               |
| `GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY` | optional, default 200: destination city search (autocomplete, and the chosen city's details); also counted in `GOOGLE_MAX_REQUESTS_PER_DAY`                                       |
| `LLM_PROVIDER`                             | `openrouter` (or `fake`)                                                                                                                                                          |
| `OPENROUTER_API_KEY`                       | needed with `LLM_PROVIDER=openrouter`                                                                                                                                             |
| `OPENROUTER_MODEL`                         | needed with `LLM_PROVIDER=openrouter`                                                                                                                                             |
| `LLM_MAX_REQUESTS_PER_DAY`                 | optional, default 100                                                                                                                                                             |
| `LLM_BOT_MAX_REQUESTS_PER_DAY`             | optional, default 200: LLM calls of the Telegram agent per day (also counted in `LLM_MAX_REQUESTS_PER_DAY`)                                                                       |
| `LLM_REASONING_EFFORT`                     | optional, default `low`                                                                                                                                                           |
| `DESTINATION_IMAGES`                       | `wikimedia` (destination photos) or `off`                                                                                                                                         |
| `DESTINATION_IMAGES_CONTACT`               | needed with `DESTINATION_IMAGES=wikimedia`: an email or URL for Wikimedia's User-Agent policy                                                                                     |
| `CORS_ORIGINS`                             | leave unset (the Vercel rewrite is same-origin)                                                                                                                                   |
| `AUTH_RATE_LIMIT_PER_MINUTE`               | optional, default 10                                                                                                                                                              |
| `TRUST_PROXY_HOPS`                         | `2` (Vercel's rewrite + Render's proxy); see Notes                                                                                                                                |
| `TELEGRAM_BOT_TOKEN`                       | optional: the Telegram bot's token from BotFather. Set all three Telegram names or none; see step 5                                                                               |
| `TELEGRAM_WEBHOOK_SECRET`                  | optional: 16-256 characters of A-Z a-z 0-9 _ -, e.g. from `openssl rand -hex 32`                                                                                                  |
| `TELEGRAM_BOT_USERNAME`                    | optional: the bot's username without the @, e.g. `YoniTripGuideBot`                                                                                                               |
| `TELEGRAM_DEFAULT_TIMEZONE`                | optional, default `Asia/Jerusalem`: the time zone for the bot's /today and /tomorrow                                                                                              |

Do not set `PORT`: Render provides it.

With `NODE_ENV=production` the API refuses to start, and says why in the Render logs, if
`JWT_SECRET` is shorter than 32 characters or `PLACES_PROVIDER`, `LLM_PROVIDER`,
`ALLOW_REGISTRATION` or `DESTINATION_IMAGES` is missing.

After the first deploy, open `https://<your-service>.onrender.com/health`: it should
answer `{"status":"ok","db":"up"}`.

Google key: Render has no fixed outbound IP, so restrict `GOOGLE_MAPS_SERVER_KEY` by
**API** (Places API (New) and Geocoding API only) in the Google Cloud console, not by IP.

## 3. Vercel (web app)

1. In `apps/web/vercel.json`, replace `YOUR-RENDER-SERVICE.onrender.com` with your Render
   service's host name and commit it. The API has no global prefix, so the rewrite drops
   `/api`: `/api/trips` on Vercel → `https://<render-host>/trips`.
2. Create a Vercel project from the same GitHub repository:

| Setting          | Value                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------- |
| Root Directory   | `apps/web`                                                                                |
| Framework Preset | Vite                                                                                      |
| Install Command  | `cd ../.. && npm ci --include=dev` (installs the npm workspaces from the repository root) |
| Build Command    | `npm run build`                                                                           |
| Output Directory | `dist`                                                                                    |
| Node.js version  | 24.x                                                                                      |

Keep _Include files outside the Root Directory in the Build Step_ turned on (the default):
the install runs at the repository root.

The web app always calls the relative `/api`, and `apps/web/vercel.json` holds the `/api`
rewrite, the SPA fallback (every other path serves `index.html`) and a few security headers.

One optional environment variable on Vercel: `VITE_GOOGLE_MAPS_BROWSER_KEY`, the browser
key for the trip page's day map. Use a separate key from the API's `GOOGLE_MAPS_SERVER_KEY`,
restricted to HTTP referrers (`http://localhost:5173/*` and your Vercel domain) and to the
Maps JavaScript API only, with a daily quota cap. It is built into the bundle, so redeploy
after changing it. Without it the day map card is not shown.

## 4. First production user

1. Deploy the API with `ALLOW_REGISTRATION=true`.
2. Open the Vercel site and register your own account.
3. In Render, change `ALLOW_REGISTRATION` to `false` and save (Render restarts the service).
4. Check: logging in still works, and registering a new account answers "Registration is
   closed".

## 5. Telegram bot (optional)

The bot "יוני מדריך הטיולים" (`@YoniTripGuideBot`) gets the schedule from "הטיול מוכן" and
answers /today, /tomorrow and /schedule. Without the `TELEGRAM_*` settings it is off and the
button stays "בקרוב".

Free-text messages go to the AI agent (it uses the `LLM_*` settings). It can read the trip and
**propose** schedule changes; a change is saved only after the user taps "אשר ✓" under the
preview, and only if the schedule did not change in the meantime (otherwise the user is asked
to request it again). The website shows the change on its next load. After a deploy that adds
keyboard buttons (such as "שיחה חדשה"), users see them after their next /start or "עזרה".

1. In Render → _Environment_, add `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and
   `TELEGRAM_BOT_USERNAME` (and `TELEGRAM_DEFAULT_TIMEZONE` if not Asia/Jerusalem), then
   redeploy. The API refuses to start if only some of the three are set.
2. Tell Telegram where to send updates. Run this **once from your own machine**, with the
   same token and secret in the root `.env` (or exported in the shell), and the Render URL:

   ```
   npm run telegram:set-webhook -w @trip-planner/api -- https://<your-service>.onrender.com
   ```

   It sets `https://<your-service>.onrender.com/telegram/webhook` with the secret, asks only
   for messages and button presses, and drops updates that waited from before. It prints
   only "Webhook set" or Telegram's error, never the token or the secret. Run it again only
   when the API URL or the secret changes.

3. Check it:

   ```
   npm run telegram:info -w @trip-planner/api
   ```

   It prints the webhook URL, how many updates are waiting, and the last delivery error
   (for example a 403 means the secret on Render and the one used in step 2 differ).

**Rotating the token** (if it leaked): in Telegram, open BotFather → `/revoke` → pick the bot.
The old token stops working at once. Put the new one in Render (`TELEGRAM_BOT_TOKEN`) and in
your local `.env`, redeploy, and run step 2 again. To rotate the webhook secret, change
`TELEGRAM_WEBHOOK_SECRET` in both places, redeploy and run step 2 again. Linked users stay
linked in both cases.

## Notes

- Free Render services sleep when idle; the first request after a pause can take up to a
  minute, so the first page load may be slow or need a retry.
- Destination photos come from Wikipedia / Wikimedia Commons (free licenses only) and are
  cached in the `destination_images` collection (30 days; "no photo" for 3 days). The
  browser loads the images directly from Wikimedia's image servers, and the trip page
  shows the author, license and a link to the file page, as the licenses require.
- The daily caps (`GOOGLE_MAX_REQUESTS_PER_DAY`, `LLM_MAX_REQUESTS_PER_DAY`) are kept in
  memory: they reset when the service restarts.
- Login and register are limited per IP (`AUTH_RATE_LIMIT_PER_MINUTE`). In production the
  API reads the client IP from `X-Forwarded-For`, trusting `TRUST_PROXY_HOPS` proxies.
  Requests reach Render through Vercel's rewrite, so with the default of 1 the API would
  see Vercel's IP and all users would share one limit; `2` counts each user separately.
  The trade-off: someone calling the Render URL directly can fake that header. After the
  first deploy, check the API logs or a test request to confirm the IP is the real one.
