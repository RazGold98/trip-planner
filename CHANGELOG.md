# Changelog

A trip planner built around a hotel, with a website and a Telegram bot.

## Stage 2: Trip planning

### 2.5 Hotel autocomplete (2026-11-30)

1. Added hotel search to the trip form: the user types at least 3 letters, picks a hotel from up to 5 Google suggestions, and the form fills the address, while a typed hotel name without a pick still works.
2. Built two protected endpoints, `GET /places/hotels/autocomplete` and `GET /places/hotels/:placeId`, that use Google Places API (New) with session tokens and only the cheapest fields, and show a "Google Maps" attribution under the suggestions.
3. Followed Google's 30-day rule for coordinates: they are no longer stored on the trip, but in a `TripLocation` collection with a TTL index that deletes them after 25 days, and they are looked up again when needed.
4. Stored only the Google place id on the trip, together with the hotel name and address the user typed or picked, removed the old coordinates from existing trips, and raised the daily Google cap to 300.
5. Wrote tests for the hotel search, the TTL collection and the location lookup with a mocked Google API, which brought the suite to 238 tests.

### 2.4 Website for trips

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
