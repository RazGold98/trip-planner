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
  'street_food',
  'fine_dining',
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

export const TRIP_NOTES_MAX_LENGTH = 500;
