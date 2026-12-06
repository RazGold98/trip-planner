# Changelog

A trip planner built around a hotel, with a website and a Telegram bot.

## Stage 5: Telegram bot

### 5a Telegram bot: link and send (2026-12-06)

1. "הטיול מוכן" now works when the bot is set up: the first time it opens "חיבור לטלגרם" with two short steps and "פתח את הבוט בטלגרם", which opens the bot with a one-time link. The page checks every 3 seconds (paused in a hidden tab, for up to 10 minutes) and, once the chat is linked, shows "מחובר" and sends the schedule by itself. Later clicks send at once, with a short message ("הלוז נשלח לטלגרם", an empty schedule, a blocked bot or try again). "נתק טלגרם" unlinks. Without the bot settings the button stays disabled with "בקרוב".
2. The bot "יוני מדריך הטיולים" (no AI yet) answers /today and /tomorrow (by the date in `TELEGRAM_DEFAULT_TIMEZONE`, default Asia/Jerusalem), /schedule (every day, then day buttons that show a day), /stop (unlink) and /help. It talks about the trip that is on now, else the next one, else the last one. Each day lists the time, the place name linked to Google Maps, the user's note and the blocks, with "מקור נתוני המקומות: Google Maps", and long days are split into several messages.
3. Added `POST /telegram/link-token` (a one-time token for 10 minutes; only its SHA-256 hash is stored, 5 a minute per user), `GET /telegram/status`, `DELETE /telegram/link`, `POST /trips/:id/schedule/send` (owner only, 5 a minute per user; `NOT_LINKED`, `EMPTY_SCHEDULE` and `TELEGRAM_UNAVAILABLE` errors) and the webhook `POST /telegram/webhook`, which checks Telegram's secret header in constant time (403 otherwise), answers at once, ignores repeated updates, group chats and more than 20 messages a minute from one chat, and logs no message text or tokens. New collections `telegram_links` and `telegram_link_tokens`; only place ids are stored, and names come from the server's memory or the existing resolve service (at most 20 lookups per send, within its daily cap).
4. New optional settings `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME` (all three or none) and `TELEGRAM_DEFAULT_TIMEZONE`, and two scripts to run by hand: `telegram:set-webhook` and `telegram:info` (see DEPLOY.md).

## Stage 4: Deployment

### 4.4b Trip page polish (2026-12-05)

1. Restyled the trip page in the editorial look: the destination photo (or flat charcoal) hero with a huge white title, a small outlined flag, plain white date and hotel lines and simple edit/delete pills; a flat preferences card with outlined tags.
2. Redesigned the attraction cards (name, an outlined "מותאם לטיול שלך" tag, one meta line, the address, "הוסף ליום" and a round map button), with one "כל המקומות כאן מאומתים מול Google Maps" line under the bank title instead of a badge on every card, and 2 or 3 columns depending on the schedule panel.
3. Rebuilt the details window (photo first, big title, calm sections with thin lines, a fixed footer with "הוסף ליום" and "פתח במפה", no blur) and refined the schedule panel (outlined day tabs, gray dashed block rows, a quiet "הטיול מוכן"). The intro now says the schedule is available and only the Telegram bot is coming.

### 4.4a App restyle foundation (2026-12-05)

1. Moved the logged-in app to the editorial look: near-black for primary buttons and selected states, white surfaces with 1px lines, pill buttons, Heebo 800/900 titles, quiet status colors, and no gradients or glows anywhere. The sidebar is charcoal with a text-only wordmark.
2. Rebuilt "הטיולים שלי": a big title and large trip cards with the destination photo, a flat dark overlay and the photo credit in the corner (a flat card with the flag when there is no photo). Photo lookups start only near the screen, run at most 3 at a time and stay under the API's per-minute limit.
3. Simplified the create/edit form, the intro window (line icons instead of illustrations) and the delete confirmation, and removed the old illustrations and unused styles.

### 4.3 Editorial landing page (2026-12-05)

1. Replaced the logged-out screen with an editorial landing page: a full-screen beach photo with a huge black headline, a floating bar, four flat-color "how it works" blocks, "למה זה טוב" and a final call to action.
2. Login and register now open in a window from the bar or the hero; /register opens the register tab, and a visitor sent here from a protected page gets the login window and returns to that page afterwards.
3. Checked the headline and text contrast on the real photo at several screen sizes and placed the text over the light water and sand instead of adding an overlay.

### 4.2 Schedule blocks (2026-12-05)

1. Added blocks of your own time to the schedule: under each day's list, small buttons add "הגעה מהשדה", "מנוחה" or "שנ״צ" to the end of the open day, and "בלוק חופשי" opens a short field for a title (up to 40 characters; Enter adds, Escape cancels). The same block can be added as many times as needed.
2. Blocks look different from places (a tinted row with a dashed border and a round icon) but work the same way: time, note, "העבר ליום...", remove, drag to reorder or onto another day's tab, and "סדר לפי שעה" sorts them together with places. A custom block's title can be changed by clicking it. Blocks count toward the 15-per-day and 60-per-trip limits; when a day is full, the buttons are disabled with a short explanation.
3. The API stores blocks in the same schedule as `{ kind: 'block', blockType, title (custom only), dayIndex, order, time, note }`: only the user's own data, never Google content. Places are now stored with `kind: 'place'`, and items saved before this change (without a kind) still load as places, with no migration. Blocks are never sent to Google and never resolved. Invalid blocks (a custom block without a title, a title on another type, a block with a place id, a place without one) are answered with a clear 400.

### 4.1 Trip schedule (2026-12-05)

1. Added a schedule to the trip page: a panel on the left with a tab for every day of the trip (for example "יום ה׳ 10.12", with how many activities it has). Drag an attraction card onto the day's list or onto a day tab, or use "הוסף ליום" on the card or in the details window. Inside a day, drag rows by their handle to reorder them (also with the keyboard), and each row has an optional time, a short note (up to 200 characters), "העבר ליום..." and remove. "סדר לפי שעה" puts the timed activities in order. Cards already in the schedule show "בלוז · יום N" and offer "הסר מהלוז".
2. On computers the panel stays in view while scrolling and can be collapsed (the choice is remembered). Below 1100px it opens as a sheet from the bottom with the floating "הלוז שלי" button, which shows the number of activities. The "הטיול מוכן" button is shown, disabled, with a note that sending the schedule to the Telegram bot is coming soon.
3. Changes save by themselves less than a second after the last edit, one save at a time, with "שומר..." / "נשמר" / "השמירה נכשלה, נסה שוב" (with a retry button). Unsaved changes are kept after a failed save and are sent when the page is hidden or closed. If the schedule was changed somewhere else, the page loads the newer one and says so.
4. Added `GET` and `PUT /trips/:id/schedule` (trip owner only; saving is limited to 60 a minute per user). Only the Google place id and the user's own choices (day, order, time, note) are stored, in a new `trip_schedules` collection: up to 60 activities per trip, 15 per day, each place once. Each save carries the version it was based on, and an older version is answered with 409 and the current schedule. When the trip's dates are shortened, activities on removed days are dropped and the page says how many once. Deleting a trip deletes its schedule.
5. Added `POST /trips/:id/places/resolve` (up to 10 place ids, only places already in the trip's schedule, 20 requests a minute per user) to restore names for saved activities that neither the server's short memory nor the loaded attractions list has. It asks Google only for the name, location, type, status and Maps link, keeps the answer in memory for 10 minutes, and has its own daily cap, `GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY` (default 40). A place that closed shows "המקום כבר לא זמין".
6. Added `@dnd-kit/core`, `@dnd-kit/sortable` and `@dnd-kit/utilities` (MIT) for drag and drop with mouse, touch (long press) and keyboard, with Hebrew screen reader instructions and announcements, and without animations when the system asks for reduced motion.

### 4.0a Fix API rewrite query parameter (2026-12-03)

1. Fixed hotel search and the attractions list returning 400 "property path should not exist" on the deployed site. The Vercel `/api` rewrite used `$1` in its destination while its source named the captured path `:path*`, so Vercel added the unused name as an extra `?path=...` query parameter, which the API rejects. The destination now uses `:path*`, as in Vercel's own example.
2. Made the API ignore a `path` query parameter added by a proxy, by removing only that key from the address before validation, so every other unknown query parameter still answers 400. Tested on hotel search, hotel details and the trip's places.

### 4.0 Production readiness (2026-12-03)

1. Made the API ready for Render: `npm run start:prod -w @trip-planner/api` runs the built server, which listens on `PORT` on all network interfaces, and `GET /health` stays a light check for the platform.
2. Made the server refuse to start in production when `JWT_SECRET` is shorter than 32 characters, `MONGODB_URI` is missing, or `PLACES_PROVIDER`, `LLM_PROVIDER` or `ALLOW_REGISTRATION` is not set explicitly, listing every problem by name and never printing a value.
3. Added `ALLOW_REGISTRATION`: with `false`, registering answers 403 "Registration is closed" while login keeps working.
4. Limited login and register to 10 attempts per minute per IP (`AUTH_RATE_LIMIT_PER_MINUTE`), answering 429 after that, and kept the same 401 message for a wrong email or password.
5. Added security headers with helmet, CORS only for the origins in `CORS_ORIGINS` (none by default), trust proxy in production (`TRUST_PROXY_HOPS`) so the rate limit sees the real client IP, and production logs without debug output.
6. Added `apps/web/vercel.json` with the `/api` rewrite to Render (placeholder address), the single-page-app fallback and security headers, and checked that the web build uses only the relative `/api` address and builds from a clean `npm ci`.
7. Added `DEPLOY.md` with step-by-step setup for MongoDB Atlas, Render and Vercel and the first production user, and listed every production setting in `.env.example`.

## Stage 3: Trip planning with an LLM

### 3.5 Place details (2026-12-04)

1. Clicking an attraction card (or pressing Enter or Space on it) now opens a details window: a centered window on computers and a sheet from the bottom on phones. It shows up to 4 photos from Google with the photographer's credit, Google's own short description of the place, the rating, the opening hours for the week with today highlighted (by the place's own time zone), and buttons for the website, the phone and Google Maps. Each part appears only when Google has it.
2. Added `GET /trips/:id/places/:placeId/details` and `GET /trips/:id/places/:placeId/photos/:index` (trip owner only, rate limited per user). Details are fetched from Google only when a card is opened, one place at a time, and only for a place the server just showed for that trip. Photos are shown straight from Google's temporary address, so the API key never reaches the browser. Everything is kept in memory for a few minutes only and never stored. When Google is slow, down, or a daily limit is reached, the window says so calmly instead of failing.
3. Details and photos are more expensive Google requests, so each has its own daily cap: `GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY` (default 30; it replaces `GOOGLE_HOURS_MAX_REQUESTS_PER_DAY`, which still works) and `GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY` (default 80). The unused opening-hours endpoint from 3.3 was removed; its data is part of the details now.
4. Turned off the short description line on the cards (it repeated the category and distance), so the cards are compact again and no LLM calls are made for descriptions. The descriptions endpoint stays in the API, unused.

### 3.4 Short descriptions (2026-12-04)

1. Added a short Hebrew description to every attraction, built only from what Google already told us: what the place is (and the cuisine for restaurants) and its distance from the hotel, for example "בית קפה במרחק 362 מ' מהמלון". The places answer now includes it for every place, so nothing breaks for older clients.
2. Added `POST /trips/:id/places/descriptions` (trip owner only, 10 requests a minute per user, up to 40 places per request): one LLM call writes a short sentence for each place, using only those same fields and only for places the server itself just sent for the trip. Every sentence is checked automatically: length, one sentence, no links, no numbers except the place's own distance, no claims or marketing words (ratings, prices, hours, "best", "famous" and similar), and mostly Hebrew. Anything that fails, or any LLM problem, falls back to the plain description. Accepted sentences are kept in memory for an hour and are never stored.
3. Showed the description under each place name on the cards. The plain description appears first, and the checked wording fades in when it arrives, with a small sparkle that explains it was written automatically from Google Maps data only.
4. Added `npm run description:check -w @trip-planner/api`, a manual check that sends 12 sample places to the real LLM and prints every answer, whether it was accepted, and why.

### 3.3 Verification layers (2026-12-04)

1. Showed only verified places: a place must have a Google place id, a name and a location, and Google must say it is open for business (OPERATIONAL). Places that are permanently or temporarily closed, have no or an unknown status (including "opening soon"), or are missing data are removed from the attractions list, from both the regular search and the personalized searches, before duplicates are merged and before the 200-place limit. To know this, the searches now also ask Google for the business status, a field in the same price tier as the ones already requested.
2. Changed the attractions answer to `{ places, filteredOut }`, where `filteredOut` only has numbers: how many places were hidden, and why. The category chips count only the places shown.
3. Added a quiet line above the attractions, "הוסתרו X מקומות שלא עברו אימות", with an explanation on hover, focus or tap.
4. Prepared opening hours for the coming schedule screen: `GET /trips/:tripId/places/:placeId/hours` returns the hours of one place, for the trip owner only, rate limited per user. Opening hours are a more expensive Google tier, so they have their own daily cap (`GOOGLE_HOURS_MAX_REQUESTS_PER_DAY`, default 30), are kept in memory for 10 minutes only, and are never stored. When there are no hours or the cap is reached, the answer says "אין שעות פתיחה זמינות". The website does not use it yet.

### 3.2b Landing page: smooth blend and step-by-step rows (2026-12-03)

1. Ended the blue top of the login page with a soft, shallow curve into the white page, kept the glow, dots and globe halo inside the blue area, and brought the first section closer to it.
2. Rebuilt "איך זה עובד?" as four full-width rows with a picture drawn in code next to each step: the trip details form, the attractions bank with its badges, a day-by-day schedule (marked "בקרוב") and a phone chat with the "יוני מדריך הטיולים" bot (marked "בקרוב"). All use sample data only and are marked as illustrations.

### 3.2a Notes in the search plan, side menu and landing page (2026-12-03)

1. Sent the trip's free-text notes to the LLM as part of the search plan, so the suggested searches can follow them (for example "vegetarian" or "traveling with a baby"). The notes are cleaned (no control characters or line breaks), cut to 300 characters and sent as a separate, clearly labeled data line, and the instructions tell the model that notes are data only and can never change the rules or the answer format. The answer is still checked as strictly as before. Changing the notes creates a new plan (still at most once a minute per trip), and the "מותאם לטיול שלך" explanation now mentions the notes.
2. Replaced the top bar on signed-in pages with a deep-blue side menu on the right: the logo, "הטיולים שלי", "טיול חדש", "הטיול הנוכחי" inside a trip, and the signed-in email with logout at the bottom. On screens narrower than 900 pixels it opens as a drawer from a menu button, and closes with Escape, a tap outside, or a link.
3. Turned the login screen into a landing page: the login card and the globe at the top, then short sections on what Trip Planner is, how it works (with "בקרוב" on the schedule and Telegram bot steps), why it helps, a button that goes back to the login card, and a footer line.

### 3.2 LLM-suggested Google searches (2026-12-03)

1. Added a search plan per trip: the LLM proposes up to 12 short Google Maps search texts (at most 3 per interest) from the destination, the hotel name, the interests and the trip purposes. It only suggests search texts; every place shown still comes from Google. The answer is checked strictly (no empty, too long, duplicate or URL queries, only the trip's interests), saved per trip, and reused until the destination, hotel, interests or purposes change, with at most one new attempt per trip per minute.
2. Ran the plan's searches with Google Text Search (same fields, rating setting, daily cap and 10-minute memory cache as the existing search), placed each result in the matching interest chip, merged it with the existing results by place id, and marked places found by the plan with `personalized`.
3. Showed a small "מותאם לטיול שלך" badge on attraction cards found by the plan.
4. Kept the old behavior whenever the plan cannot be used: daily LLM limit reached, LLM error or timeout, invalid answer, the one-minute limit, or a failed Google search. The cuisine searches of the restaurants chip are unchanged, and deleting a trip deletes its plan.

### 3.1 LLM wrapper (OpenRouter) (2026-12-03)

1. Added an LLM module on the server with no user endpoints yet: other modules call `LlmService.complete()` with a system prompt, the messages, and optional temperature (default 0.2), answer length and JSON mode, and get back the text, the model, the token usage and the finish reason.
2. Added two providers chosen by `LLM_PROVIDER`: a fake one (the default) that answers with fixed text and can be set in tests to return plain text, fenced JSON, broken JSON, an error or a timeout, and an OpenRouter one that calls the OpenRouter chat completions API.
3. Made the OpenRouter calls safe: a time limit on each request (504 when it runs out), one retry after a short wait on a network error or a server error but none on a 4xx, a 502 for any other failure, and no key or upstream text in logs or responses.
4. Added a daily cap on LLM requests (`LLM_MAX_REQUESTS_PER_DAY`, default 100, retries counted) that resets at midnight UTC and answers 503 when used up, and logged token counts at debug level only.
5. Made the server refuse to start with `LLM_PROVIDER=openrouter` when `OPENROUTER_API_KEY` or `OPENROUTER_MODEL` is missing, and added the new settings to `.env.example`.
6. Added `npm run llm:ping -w @trip-planner/api`, which makes one tiny real call and prints the answer and token usage, and runs only with `LLM_PROVIDER=openrouter`.
7. Added `extractJson`, which finds the JSON in a model's answer: the whole text, else the first ``` fence, else the span from the first `{` to the last `}` (or `[` to `]`), and returns null when nothing parses. It has tests for plain JSON, fences, text around the JSON (also in Hebrew), arrays, braces inside strings, broken JSON and an empty string.
8. Fixed empty answers from reasoning models: added a `reasoning` setting (OpenRouter `reasoning.effort`: none, minimal, low, medium or high; default from `LLM_REASONING_EFFORT`, which defaults to low) and asked OpenRouter to leave the reasoning text out of the response. The server now also reads answers sent as a list of text parts, and when an answer is empty it logs the finish reason, the token counts (with reasoning tokens) and the field names of the message, never the text.
9. Raised the `llm:ping` answer limit from 16 to 256 tokens, so a reasoning model has room to think and answer, and made it print the reasoning tokens too.

## Stage 2: Trip planning

### 2.13a Better destination photo selection (2026-12-03)

1. Checked that each candidate photo really shows the destination: its file name, description or Commons categories must name the city (in Hebrew or English, from the Wikipedia article titles, or a common local spelling such as Praha or Wien), and a photo that names another known city, or is filed under another place, is rejected. This fixes the Prague trip showing a photo of Brno.
2. Ranked the candidates instead of taking the first one that passes: skylines, views, old towns, bridges, castles, squares and similar get points, while photos of parades, protests, festivals, crowds, concerts, portraits and interiors are rejected (when the file name says so) or ranked down. This fixes the Tel Aviv trip showing a Pride parade photo.
3. Gathered more candidates: the lead photos of both the Hebrew and English articles, up to 8 photos from the article, and Commons searches for "<city> skyline" and "<city> cityscape", with at most 10 Wikimedia requests per lookup and at most 3 at a time.
4. Added a small table of hand-picked Commons photos (empty for now, with instructions), used first but still license-checked, and `npm run destination-image:check -w @trip-planner/api -- "<city>" "<country>"`, which prints every candidate with its score and reasons.
5. Added a version to the saved photos, so photos chosen with the old rules (such as Prague and Tel Aviv) are looked up again with the new ones.

### 2.13 Destination photo hero (Wikimedia) (2026-12-03)

1. Added a free photo of the destination city behind the trip page title, found on Hebrew Wikipedia first and then English Wikipedia: the article's main photo, or another photo from the article. Only landscape photos at least 1000 pixels wide, under a free license (CC BY, CC BY-SA, CC0 or public domain) and not a map, flag, coat of arms or logo are used.
2. Added `GET /destinations/image` on the server (signed-in users, 30 requests per minute each). It only talks to Hebrew and English Wikipedia and Wikimedia Commons, with an 8-second time limit, one retry on a network error and a User-Agent with a contact address, and returns a standard 1280-pixel image address with the author and license. Results are saved in the database for 30 days ("no photo" for 3 days), and requests for the same city at the same time share one lookup.
3. On the trip page the photo fades in behind a dark gradient, with the title, buttons and hotel and dates boxes on frosted glass, the country flag as a chip next to the pin, a very slow zoom (off for users who ask for reduced motion), and a credit line with the author, the license and a link to the file on Wikimedia. Trips without a photo keep the flag background.
4. Added a thin photo strip to the trip cards on the home page, looked up only when a card comes into view, at most 3 at a time.
5. Added the settings `DESTINATION_IMAGES` (wikimedia or off; off by default and required in production) and `DESTINATION_IMAGES_CONTACT`.

### 2.12 Stronger country flag detection (2026-12-03)

1. Fixed the missing flag for Germany and a few other countries: the browser still gives old, retired country codes their current names (DD, East Germany, is called "Germany"; VD is "Vietnam"; BU is "Myanmar"), and those codes have no flag. Retired codes are now skipped, which also fixes Vietnam, Myanmar, Yemen, Serbia, Zimbabwe, Vanuatu and Curaçao.
2. Matched country names in more languages (Hebrew, English, German, French, Spanish, Italian, Russian and Arabic) and added more alternatives such as "Deutschland", "U.S.", "Britain", "Scotland" and "Türkiye", and ignored invisible direction marks pasted with Hebrew text.
3. When the country name is not recognized, the flag now comes from the last part of the hotel address, or of the city when it has a comma. In development, an unrecognized country name is reported in the browser console.
4. Added the first web tests, run with Node's built-in test runner (no new packages): 63 checks for country names and the fallbacks, part of `npm run check`.

### 2.11 Trip intro modal (2026-12-03)

1. Added a "how it works" guide that opens when the user clicks "תכנן טיול" on the home page: four steps (destination and hotel, dates and preferences, the attractions bank, and the coming schedule and Telegram step marked "בקרוב"), each with its own drawing, a step counter, clickable progress dots, "הבא", "הקודם" and "דלג", and a last "בואו נתחיל" button that opens the new trip form.
2. Made the guide an accessible dialog: focus moves into it and stays inside, Escape, the X button and a click outside close it, focus goes back to the button that opened it, and the page behind does not scroll. On phones it opens as a sheet from the bottom, and its animations are turned off for users who ask for reduced motion.
3. Added "אל תציגו שוב" on the last step, saved in the browser (a blocked storage just shows the guide again), so "תכנן טיול" then goes straight to the form, and a small "איך זה עובד?" button on the home page that always opens the guide.

### 2.10 Logo link, Google rating, flag colors (2026-12-03)

1. Made the logo and the "Trip Planner" name in the header a link to the home page from every page, with a visible focus ring.
2. Changed GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS so that, when it is on, the server asks Google only for the rating and the number of ratings and returns them on each place. It no longer asks for opening hours. The flag stays off by default, because these two fields move every Nearby Search request from the Pro price ($32 per 1000, 5,000 free a month) to the Enterprise price ($35 per 1000, 1,000 free a month).
3. Added a rating line to the attraction cards when a rating exists (a star, the rating with one decimal and the number of ratings), and a "מיון לפי דירוג" toggle that sorts the list by rating in the browser. Neither shows when there are no ratings.
4. Made the attraction cards shorter by showing the address as one small line that ends with "…" when it is too long, with the full address on hover.
5. Showed the trip page flag in its real colors, moved it below the edit and delete buttons, and put frosted glass only behind the title, the buttons and the hotel and dates boxes, so the text stays readable.

### 2.7d Deep-blue login and register (2026-12-01)

1. Gave the login and register screen a full-page deep-blue gradient (navy to indigo) with a slowly drifting aurora glow and a faint dot grid, while the rest of the site stays light.
2. Turned the globe into a glowing version for the dark background, with a blue sphere, a soft halo, light continents and grid lines, a glowing flight path and pins, and translucent glass chips instead of the white pills. On phones it becomes a small glowing orb above the form.
3. Made the form card a light frosted-glass card with a soft glow, added an accent glow to the input focus ring and a light shine on the main button on hover, and kept all text at AA contrast.
4. Added a short entrance animation (the card slides up and the globe fades in), turned off with all other motion for users who ask for reduced motion, and made the page dark from the first paint, with no white flash.
5. Added the dark-screen colors as `--auth-*` tokens in the shared token file.

### 2.7c Stronger flag backdrop (2026-12-01)

1. Made the trip page flag a clear feature: a large, sharp, slightly tilted flag with rounded corners and a soft shadow that fills most of the hero's visual side, at higher opacity, with only the edge facing the text faded.
2. Added a gentle wave and a light sheen that sweeps across the flag every 10 seconds; both stop for users who ask for reduced motion.
3. Put a frosted white glass behind the title row and the hotel and dates boxes when a flag is shown, so all text keeps AA contrast over any flag.
4. Showed the flag as a strip across the top of the hero on phones, and made the flag on trip cards a little larger (24x18).

### 2.7b Destination pin and country flag backdrop (2026-12-01)

1. Added a map pin in a soft accent circle next to the destination on each trip card and in the trip page hero.
2. Added the trip country's flag: a small rounded flag on trip cards, and a large, faded, slowly drifting flag behind the trip page hero title that stays still for users who ask for reduced motion and is shown smaller on phones.
3. Found the country code in the browser from the typed country name, in Hebrew or English, using the browser's built-in country names plus a short list of common alternatives such as "ארה״ב", "UK" and "UAE". When no country matches, no flag is shown.
4. Bundled the flags from the `flag-icons` package (MIT) with the site, with no CDN. The list of flag files loads only the first time a flag is needed, and each flag image downloads only when it is shown.

### 2.7 Visual polish (2026-11-30)

1. Refreshed the design tokens: a soft neutral background, white cards, one indigo accent with an indigo-to-blue gradient for the main actions, lighter status colors, larger rounded corners, soft layered shadows, and the Inter and Heebo fonts bundled with the site.
2. Replaced the dark header with a light, sticky header with a small logo, a user chip and an outlined logout button, and gave buttons, inputs and chips one consistent set of primary, secondary, ghost and danger styles with clear focus rings.
3. Turned the home page into a split layout with a hero card, a grid of trip cards with icons, and a decorative, animated globe drawn in SVG (no map and no Google calls), which becomes a short banner on phones.
4. Gave the trip page a hero header with the hotel and dates, colored category dots and a clearer "verified" badge on the attraction cards, and the same look for the login page, the trip form and the delete confirm.
5. Replaced the loading texts with shimmering placeholders and added short fade-in animations, which are all turned off for users who ask for reduced motion.

### 2.9 Lower Google request cost (2026-11-30)

1. Lowered the default daily Google cap to 150 requests, which stays inside the free 5,000 Nearby Search requests a month (after that about $0.032 per request).
2. Stopped running the cuisine searches on page open: they now run only the first time the user opens the "מסעדות" chip, through a new `cuisines=true` option of the places endpoint, and the website merges them into the list.
3. Cut the cuisine searches from 15 to the 8 most common: fine dining, Italian, Asian, sushi, Middle Eastern, burger, vegetarian and vegan.
4. Brought the worst case down from 40 requests per page open to 25, plus 8 when the restaurants chip opens, and the suite to 287 tests.

### 2.8 Wider search and restaurant subtypes (2026-11-30)

1. Changed the Google search to send one request per chosen interest, plus one per cuisine when the trip has restaurants, at most 4 at a time, and to merge, dedupe and sort the results, so a trip now gets up to 200 places instead of about 12.
2. Added a cuisine subcategory to restaurants (for example sushi, ramen, vegan or fine dining), and a second row of cuisine chips with counts under the "מסעדות" chip.
3. Kept the answer of the same search in memory for 10 minutes, so reopening a trip does not call Google again, while every real request still counts against the daily cap, which is now 1000 by default.
4. Returned the places that did come back when only some of the requests fail, and showed the first 24 places with a "הצג עוד" button for the rest.
5. Wrote tests with a mocked Google API for merging, deduping, cuisines, the cache, the cap, the concurrency limit and partial failures, which brought the suite to 281 tests.

### 2.6 Edit and delete trips, restaurants interest (2026-11-30)

1. Added `PATCH /trips/:id`, which changes only the fields sent, checks the dates against the stored ones and forgets the stored hotel location when the hotel or destination changes, and `DELETE /trips/:id`, which also deletes the stored location; both return 404 for another user's trip.
2. Replaced the "fine dining" interest with one "restaurants" interest (מסעדות) that finds restaurants of any cuisine on Google, while old trips and old clients that still send "fine_dining" are mapped to it.
3. Added an "edit trip" page that reuses the trip form with the saved values and the picked hotel, and a "delete trip" button with a confirm step on the trip page and on each trip card.
4. Logged the user out on an expired token in the new edit and delete actions.
5. Wrote end-to-end tests for editing, deleting, ownership, resetting the location and the restaurants interest, which brought the suite to 265 tests.

### 2.5 Hotel autocomplete (2026-11-30)

1. Added hotel search to the trip form: the user types at least 3 letters, picks a hotel from up to 5 Google suggestions, and the form fills the address, while a typed hotel name without a pick still works.
2. Built two protected endpoints, `GET /places/hotels/autocomplete` and `GET /places/hotels/:placeId`, that use Google Places API (New) with session tokens and only the cheapest fields, and show a "Google Maps" attribution under the suggestions.
3. Followed Google's 30-day rule for coordinates: they are no longer stored on the trip, but in a `TripLocation` collection with a TTL index that deletes them after 25 days, and they are looked up again when needed.
4. Stored only the Google place id on the trip, together with the hotel name and address the user typed or picked, removed the old coordinates from existing trips, and raised the daily Google cap to 300.
5. Wrote tests for the hotel search, the TTL collection and the location lookup with a mocked Google API, which brought the suite to 238 tests.

### 2.4 Website for trips

#### 2.4c Trip screen with attractions bank (2026-11-30)

1. Replaced the trip page placeholder with a details card that shows the destination, hotel, dates, purposes, interests and notes, and a "trip not found" message for a missing trip.
2. Added an attractions bank under the card that loads up to 50 places near the hotel, with a radius select from 1 to 10 km that reloads only the bank and ignores old responses.
3. Added category chips with a count on each one, filtered by `filterPlaces`, which the user wrote, and place cards with the distance, address, a "verified" badge and a link that opens the place in Google Maps.
4. Showed clear Hebrew messages for a trip without coordinates, a used-up daily Google cap and other errors, logged the user out on an expired token, and showed the "Google Maps" attribution when the places come from Google.
5. Fixed distances so whole kilometers show without a decimal (for example "10 ק"מ"), and made `npm run check` run the tests too.

#### Light redesign (2026-11-30)

1. Replaced the dark theme with a light travel-booking look: a light gray-blue page, white cards with soft shadows and blue buttons.
2. Kept every color, size and shadow in `tokens.css`, so no page has its own hard-coded colors, and checked that all text meets WCAG AA contrast.
3. Added a shared deep blue header with the app name, the user's email and a logout button on every page except login.
4. Made the pages work on phone widths, with visible focus outlines everywhere.

#### 2.4b Trip planning form (2026-11-30)

1. Built the trip planning form with the destination, hotel, dates, purposes, interests and notes, in Hebrew and right-to-left.
2. Showed purposes and interests as toggle chips loaded from the server, with interests grouped under Hebrew headings.
3. Checked that the end date is not before the start date and that at least one purpose is picked, and showed errors under the form.
4. Sent the trip to the API and opened the new trip's page after it was saved.

#### 2.4a Trips list on the home page (2026-11-30)

1. Added a small `apiRequest` helper that sends the login token with every call and turns API errors into readable messages.
2. Added typed functions for all the trips endpoints, including places near a trip.
3. Added Hebrew names for every trip purpose and interest.
4. Showed "My trips" on the home page as cards with the city, hotel, dates in Hebrew and purpose tags, with loading, error and empty states.
5. Added placeholder pages for planning a new trip and for a single trip, both for logged-in users only.

### 2.3 Google places provider and geocoding (2026-11-29)

1. Added a Google Places provider that finds real places near the trip's hotel, and a `PLACES_PROVIDER` setting that switches between the fake and the Google provider, while tests always use the fake one.
2. Built a geocoding service that turns an address into coordinates with the Google Geocoding API, ready to be used when a trip is created.
3. Added a daily cap on Google requests (200 by default), shared by places and geocoding, that returns 503 when it is reached and resets at midnight UTC.
4. Kept the mapping from trip interests to Google place types in one file, and tuned it against real results for Prague and Tel Aviv, so hotels and restaurants no longer show up as cafes or bars.
5. Made sure no Google data is stored in the database, and brought the suite to 192 tests, all with a mocked Google API.
6. Made trip creation look up the hotel's coordinates when they are missing, and still save the trip if the lookup fails. Since 2.5 the coordinates are no longer saved on the trip but in a separate collection that expires after 25 days.
7. Wrote 5 tests for this with a fake geocoder that never calls the network.
8. Added a typecheck step to `npm run check`, so type errors in the API, its tests and the website now fail the check.

### 2.2 Places provider interface (2026-11-22)

1. Added a `PlacesProvider` interface, so the app can switch to a real places service (Geoapify or Google) later by changing one line.
2. Built a fake provider with 15 invented places near a point in Rome, all marked as `source: 'fake'` and `verified: false`.
3. Added a haversine function that measures the distance between two points, with unit tests.
4. Built `GET /trips/:id/places`, which returns places near the trip's hotel that match the trip's interests, sorted by distance, with optional `radiusMeters` and `limit`.
5. Wrote 19 end-to-end tests for places and 5 unit tests for the distance math, which brought the suite to 68 tests.

### 2.1 Trip model and trips API (2026-11-22)

1. Added a Trip model with the destination, hotel, dates, purposes, interests and notes, linked to the user who created it.
2. Kept the lists of trip purposes and interests in one file, shared by the database, the validation and a new `GET /trips/options` endpoint.
3. Built `POST /trips`, `GET /trips` and `GET /trips/:id`, all protected with JWT, so each user only sees their own trips.
4. Added validation that rejects an end date before the start date and an invalid trip id with 400.
5. Wrote 28 end-to-end tests for trips, including one that checks a user gets a 404 for another user's trip, which brought the suite to 44 tests.

## Stage 1: Accounts and login

### 1.3 Website with login (2026-11-18 to 2026-11-20)

1. Built a React + Vite + TypeScript website in `apps/web`, with a dev proxy that sends `/api` calls to the API.
2. Added a dark theme with CSS variables in `tokens.css` for colors, spacing and rounded corners.
3. Built one login/register screen in Hebrew (right-to-left), with loading and error states.
4. Added an `AuthProvider` that saves the token and a `ProtectedRoute` that sends logged-out users to `/login`.
5. Built a home page that calls `/me`, shows the user's email, and logs out when the token is no longer valid.

### 1.2 Register, login and /me (2026-11-18)

1. Added a users collection with a unique, lowercase email and a hashed password (bcryptjs).
2. Built `POST /auth/register` and `POST /auth/login`, which return a JWT that expires after 1 hour.
3. Added a duplicate-email check that returns 409, and made login return the same 401 error for a wrong password and for an unknown email.
4. Added timing-attack protection, so login takes the same time whether or not the email exists.
5. Protected `GET /me` with a JWT guard, and brought the test suite to 16 end-to-end tests that run on an in-memory MongoDB.

### 1.1 API and database (2026-11-18)

1. Set up a NestJS + TypeScript API in `apps/api`.
2. Connected the API to MongoDB Atlas, using the connection string from the root `.env` file.
3. Made the server stop at startup with a clear error message when a required environment variable is missing.
4. Added `GET /health`, which reports whether the database connection is up or down.

## Stage 0: Project setup (2026-11-17)

1. Set up the Git repository and npm workspaces for `apps/api` and `apps/web`.
2. Added `.env.example` with the keys we will need for MongoDB Atlas, JWT, OpenRouter, Google Maps and the Telegram bot.
3. Added ESLint and Prettier at the root, with one `npm run check` command for the whole repo.
4. Added a `.gitignore` that keeps `.env` and other secret files out of Git.
5. Started `docs/google-terms.md` with questions to answer about the Google Places terms.

## Next

- Stage 2: the rest of trip planning.
- Later: deploy the API to Render and the website to Vercel.
