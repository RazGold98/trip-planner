import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';

/**
 * Two maps from our interests to Google Places (New) place types:
 *
 *  (a) GOOGLE_SEARCH_TYPES_BY_INTEREST: what we SEND as `includedTypes` in
 *      Nearby Search. Google matches these against ALL of a place's types.
 *  (b) GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST: which `primaryType` values
 *      we ACCEPT when classifying a result into that interest. Always the
 *      search types plus EXTRA_ACCEPTED_PRIMARY_TYPES. A result whose
 *      primaryType is in none of the requested interests is dropped.
 *
 * Why two: a search for `bar` also returns places whose primaryType is
 * irish_pub or bar_and_grill. We want to keep those, without widening the
 * search itself.
 *
 * Only "Table A" types are allowed: Google rejects the whole request if
 * includedTypes has a type it doesn't know. All names checked against
 * https://developers.google.com/maps/documentation/places/web-service/place-types
 * on 2026-11-29. Some (e.g. cocktail_bar, irish_pub, bistro, live_music_venue,
 * scenic_spot) were added by Google on 2026-02-12.
 *
 * Order matters a little: a place gets the FIRST requested interest that
 * accepts its primaryType, so overlaps (night_club is in nightlife and clubs,
 * tourist_attraction is in scenic_views and photography) resolve in the order
 * the trip lists its interests.
 */
export const GOOGLE_SEARCH_TYPES_BY_INTEREST: Record<TripInterest, readonly string[]> = {
  // sights and culture
  museums: ['museum', 'art_museum', 'history_museum'],
  history_sites: ['historical_landmark', 'historical_place', 'monument', 'castle'],
  // No "architecture" type; these are the closest buildings/landmarks.
  // (landmark and place_of_worship are Table B only, so they can't be used.)
  architecture: ['cultural_landmark', 'church', 'mosque', 'synagogue', 'fountain', 'plaza'],
  art_galleries: ['art_gallery', 'art_studio'],
  local_markets: ['market', 'farmers_market', 'flea_market'],

  // nature and outdoors
  nature: ['park', 'national_park', 'state_park', 'botanical_garden', 'garden', 'nature_preserve'],
  hiking: ['hiking_area'],
  beaches: ['beach'],
  // No surfing/kayaking/diving types; marina and water_park are the closest.
  water_sports: ['marina', 'water_park'],
  scenic_views: ['observation_deck', 'scenic_spot', 'mountain_peak'],

  // food and drink
  // No "street_food" type; these are the usual quick/stand-style places.
  street_food: [
    'food_court',
    'snack_bar',
    'hot_dog_stand',
    'kebab_shop',
    'shawarma_restaurant',
    'falafel_restaurant',
    'taco_restaurant',
  ],
  fine_dining: ['fine_dining_restaurant'],
  coffee_and_cafes: ['cafe', 'coffee_shop'],
  wine_tasting: ['wine_bar', 'winery', 'vineyard'],
  // No craft-beer type.
  craft_beer_and_pubs: ['brewery', 'brewpub', 'beer_garden', 'pub', 'gastropub'],

  // nightlife and fun
  nightlife: ['night_club', 'dance_hall', 'karaoke'],
  clubs: ['night_club'],
  bars_and_cocktails: ['bar', 'cocktail_bar', 'lounge_bar'],
  live_music: ['live_music_venue', 'concert_hall'],
  casinos: ['casino'],

  // other
  shopping: ['shopping_mall', 'department_store'],
  spa_and_wellness: ['spa', 'wellness_center', 'sauna'],
  // No "theme_park" type in Table A.
  theme_parks: ['amusement_park', 'water_park'],
  sports_events: ['stadium', 'arena'],
  // No photography type; tourist attractions are the usual photo spots.
  photography: ['tourist_attraction'],
};

/**
 * primaryTypes we accept for an interest ON TOP OF its search types.
 * Never add: restaurant, hotel, ice_cream_shop, art_gallery (to these
 * interests). Those are what made hotels show up as cafes or bars before.
 */
export const EXTRA_ACCEPTED_PRIMARY_TYPES: Partial<Record<TripInterest, readonly string[]>> = {
  bars_and_cocktails: ['irish_pub', 'pub', 'bar_and_grill', 'brewpub', 'beer_garden'],
  nightlife: ['live_music_venue'],
  history_sites: ['city_hall', 'cemetery'],
  scenic_views: ['tourist_attraction'],
  coffee_and_cafes: ['bakery', 'bistro', 'breakfast_restaurant'],
  street_food: ['fast_food_restaurant', 'deli', 'sandwich_shop'],
};

function buildAcceptedPrimaryTypes(): Record<TripInterest, readonly string[]> {
  const accepted = {} as Record<TripInterest, readonly string[]>;
  for (const interest of TRIP_INTERESTS) {
    accepted[interest] = [
      ...new Set([
        ...GOOGLE_SEARCH_TYPES_BY_INTEREST[interest],
        ...(EXTRA_ACCEPTED_PRIMARY_TYPES[interest] ?? []),
      ]),
    ];
  }
  return accepted;
}

export const GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST = buildAcceptedPrimaryTypes();

/** Unique types to SEND for these interests, in order. Empty if none of them map. */
export function googleTypesFor(interests: readonly TripInterest[]): string[] {
  return [...new Set(interests.flatMap((interest) => GOOGLE_SEARCH_TYPES_BY_INTEREST[interest]))];
}

/**
 * The first of `interests` that ACCEPTS Google's `primaryType`, or undefined
 * when none does (e.g. 'hotel', 'restaurant'): the place is then dropped.
 */
export function categoryForPrimaryType(
  primaryType: string,
  interests: readonly TripInterest[],
): TripInterest | undefined {
  return interests.find((interest) =>
    GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST[interest].includes(primaryType),
  );
}

/**
 * Fallback for places with NO primaryType: the first of `interests` whose
 * SEARCH types appear anywhere in `placeTypes`. Loose by nature, so it uses
 * the narrower search types, not the accepted extras.
 */
export function categoryFor(
  placeTypes: readonly string[],
  interests: readonly TripInterest[],
): TripInterest | undefined {
  const have = new Set(placeTypes);
  return interests.find((interest) =>
    GOOGLE_SEARCH_TYPES_BY_INTEREST[interest].some((type) => have.has(type)),
  );
}
