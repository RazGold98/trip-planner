/**
 * Manual experiment against the REAL Google Places API. Costs real requests.
 * Never run from tests.
 *
 *   npm run places:experiment -w @trip-planner/api
 *
 * Needs GOOGLE_MAPS_SERVER_KEY in the root .env (loaded by `node --env-file`).
 * Prints name, category and distance, then the dropped places (name,
 * primaryType and why) from the same response. Prints nothing about the key.
 * Results are printed and discarded: nothing is stored.
 */
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleApiClient } from '../src/places/google-api.client';
import { type DroppedPlace, GooglePlacesProvider } from '../src/places/google-places.provider';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import type { TripInterest } from '../src/trips/trip-options';

const CITIES = [
  { name: 'Prague', lat: 50.0875, lng: 14.4213 },
  { name: 'Tel Aviv', lat: 32.0636, lng: 34.7757 },
];

const COMBOS: TripInterest[][] = [
  ['museums', 'history_sites'],
  ['bars_and_cocktails', 'nightlife'],
  ['street_food', 'coffee_and_cafes'],
  ['beaches'],
];

const RADIUS_METERS = 2000;
const LIMIT = 20;

async function main(): Promise<void> {
  if (!process.env.GOOGLE_MAPS_SERVER_KEY?.trim()) {
    console.error('GOOGLE_MAPS_SERVER_KEY is not set in the root .env. Nothing was sent.');
    process.exitCode = 1;
    return;
  }

  // Only the settings this script needs, so the cap doesn't depend on .env.
  const config = new ConfigService({
    GOOGLE_MAPS_SERVER_KEY: process.env.GOOGLE_MAPS_SERVER_KEY,
    GOOGLE_MAX_REQUESTS_PER_DAY: String(CITIES.length * COMBOS.length),
    GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'false',
  });
  const quota = new GoogleQuotaService(config);
  const provider = new GooglePlacesProvider(new GoogleApiClient(config, quota), config);

  // Debug hook: the provider hands back what it filtered out of the SAME
  // response, so printing it costs no extra requests. It is called on every
  // successful search, so `dropped` always belongs to the latest one.
  let dropped: DroppedPlace[] = [];
  provider.onDropped = (list) => {
    dropped = list;
  };

  for (const city of CITIES) {
    for (const interests of COMBOS) {
      console.log(`\n=== ${city.name} | ${interests.join(' + ')} | radius ${RADIUS_METERS} m`);
      try {
        const places = await provider.searchNearby({
          lat: city.lat,
          lng: city.lng,
          radiusMeters: RADIUS_METERS,
          interests,
          limit: LIMIT,
        });
        if (places.length === 0) console.log('  (no results)');
        for (const p of places) {
          console.log(
            `  ${String(p.distanceMeters).padStart(5)} m  ${p.category.padEnd(20)} ${p.name}`,
          );
        }
        console.log(`  dropped: (${dropped.length})`);
        for (const d of dropped) {
          console.log(`    ${d.name} | ${d.primaryType ?? '(no primaryType)'} | ${d.reason}`);
        }
      } catch (err) {
        // Our own error messages only (they never contain the key).
        console.log(`  error: ${(err as Error).message}`);
      }
    }
  }

  console.log(`\nTotal Google requests made: ${quota.used}`);
}

// Silence Nest's logger here; the script prints its own lines.
Logger.overrideLogger(['error']);
void main();
