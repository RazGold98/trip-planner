/**
 * Single source of truth for trip purposes and interests.
 * Used by the Mongoose schema (enum), the DTO (@IsIn) and GET /trips/options.
 */
export const TRIP_PURPOSES = [
  'relaxed',
  'adventure',
  'food',
  'culture',
  'family',
  'romantic',
  'bachelor_party',
  'bachelorette_party',
  'friends_party_trip',
  'couples_getaway',
  'business',
  // Who is traveling (the new-trip wizard's "עם מי נוסעים?").
  'friends',
  'solo',
] as const;

export type TripPurpose = (typeof TRIP_PURPOSES)[number];

export const TRIP_INTERESTS = [
  // sights and culture
  'museums',
  'history_sites',
  'architecture',
  'art_galleries',
  'local_markets',
  // nature and outdoors
  'nature',
  'hiking',
  'beaches',
  'water_sports',
  'scenic_views',
  // food and drink
  // 'restaurants' covers chef / fine dining restaurants too (was 'fine_dining').
  'restaurants',
  'street_food',
  'coffee_and_cafes',
  'wine_tasting',
  'craft_beer_and_pubs',
  // nightlife and fun
  'nightlife',
  'clubs',
  'bars_and_cocktails',
  'live_music',
  'casinos',
  // other
  'shopping',
  'spa_and_wellness',
  'theme_parks',
  'sports_events',
  'photography',
] as const;

export type TripInterest = (typeof TRIP_INTERESTS)[number];

/**
 * Interest values that were removed, and what they mean now. Old trips in the
 * database may still hold them; they are mapped when read and when sent again.
 */
export const LEGACY_INTEREST_ALIASES: Readonly<Record<string, TripInterest>> = {
  fine_dining: 'restaurants',
};

/** True for a removed interest value that has a current replacement. */
export function isLegacyInterest(value: string): boolean {
  return Object.hasOwn(LEGACY_INTEREST_ALIASES, value);
}

/** Maps removed interest values to their current value and drops duplicates. */
export function normalizeInterests(values: readonly string[]): string[] {
  return [
    ...new Set(
      values.map((value) => (isLegacyInterest(value) ? LEGACY_INTEREST_ALIASES[value] : value)),
    ),
  ];
}

export const TRIP_NOTES_MAX_LENGTH = 500;

/** "HH:mm", 00:00 to 23:59 (flight times on the trip). */
export const TRIP_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
