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
  // Google matches includedTypes against ALL types, and restaurant subtypes
  // (italian_restaurant, sushi_restaurant, ...) also carry 'restaurant'.
  restaurants: ['restaurant', 'fine_dining_restaurant'],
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

/** primaryType values of sit-down restaurants (Table A, "Food and Drink"). */
const RESTAURANT_SUBTYPES: readonly string[] = [
  'afghani_restaurant',
  'african_restaurant',
  'american_restaurant',
  'asian_restaurant',
  'barbecue_restaurant',
  'brazilian_restaurant',
  'breakfast_restaurant',
  'brunch_restaurant',
  'buffet_restaurant',
  'chinese_restaurant',
  // Also accepted by street_food: the trip's interest order decides (see top comment).
  'fast_food_restaurant',
  'french_restaurant',
  'greek_restaurant',
  'hamburger_restaurant',
  'indian_restaurant',
  'indonesian_restaurant',
  'italian_restaurant',
  'japanese_restaurant',
  'korean_restaurant',
  'lebanese_restaurant',
  'mediterranean_restaurant',
  'mexican_restaurant',
  'middle_eastern_restaurant',
  'pizza_restaurant',
  'ramen_restaurant',
  'seafood_restaurant',
  'spanish_restaurant',
  'steak_house',
  'sushi_restaurant',
  'thai_restaurant',
  'turkish_restaurant',
  'vegan_restaurant',
  'vegetarian_restaurant',
  'vietnamese_restaurant',
];

/**
 * primaryTypes we accept for an interest ON TOP OF its search types.
 * Never add: restaurant, hotel, ice_cream_shop, art_gallery (to the
 * non-restaurant interests). Those are what made hotels show up as cafes or bars before.
 */
export const EXTRA_ACCEPTED_PRIMARY_TYPES: Partial<Record<TripInterest, readonly string[]>> = {
  bars_and_cocktails: ['irish_pub', 'pub', 'bar_and_grill', 'brewpub', 'beer_garden'],
  nightlife: ['live_music_venue'],
  history_sites: ['city_hall', 'cemetery'],
  scenic_views: ['tourist_attraction'],
  coffee_and_cafes: ['bakery', 'bistro', 'breakfast_restaurant'],
  street_food: ['fast_food_restaurant', 'deli', 'sandwich_shop'],
  // Restaurant subtypes. Stand-style street food (shawarma, falafel, taco, kebab)
  // stays in street_food only.
  restaurants: RESTAURANT_SUBTYPES,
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

// ---------------------------------------------------------------------------
// Restaurant subcategories (cuisine) and the search plan
// ---------------------------------------------------------------------------

/** Cuisine groups shown as the second row of chips under "restaurants". */
export const RESTAURANT_SUBCATEGORIES = [
  'fine_dining',
  'italian',
  'pizza',
  'asian',
  'japanese',
  'sushi',
  'ramen',
  'indian',
  'middle_eastern',
  'mediterranean',
  'mexican',
  'french',
  'american',
  'steak',
  'seafood',
  'burger',
  'fast_food',
  'vegetarian',
  'vegan',
  'brunch',
] as const;

export type RestaurantSubcategory = (typeof RESTAURANT_SUBCATEGORIES)[number];

/** Google primaryType -> our cuisine group. Types not listed get no subcategory. */
export const RESTAURANT_SUBCATEGORY_BY_PRIMARY_TYPE: Readonly<
  Record<string, RestaurantSubcategory>
> = {
  fine_dining_restaurant: 'fine_dining',
  italian_restaurant: 'italian',
  pizza_restaurant: 'pizza',
  asian_restaurant: 'asian',
  chinese_restaurant: 'asian',
  thai_restaurant: 'asian',
  vietnamese_restaurant: 'asian',
  korean_restaurant: 'asian',
  indonesian_restaurant: 'asian',
  japanese_restaurant: 'japanese',
  sushi_restaurant: 'sushi',
  ramen_restaurant: 'ramen',
  indian_restaurant: 'indian',
  afghani_restaurant: 'middle_eastern',
  middle_eastern_restaurant: 'middle_eastern',
  lebanese_restaurant: 'middle_eastern',
  turkish_restaurant: 'middle_eastern',
  mediterranean_restaurant: 'mediterranean',
  greek_restaurant: 'mediterranean',
  spanish_restaurant: 'mediterranean',
  mexican_restaurant: 'mexican',
  french_restaurant: 'french',
  american_restaurant: 'american',
  steak_house: 'steak',
  barbecue_restaurant: 'steak',
  seafood_restaurant: 'seafood',
  hamburger_restaurant: 'burger',
  fast_food_restaurant: 'fast_food',
  vegetarian_restaurant: 'vegetarian',
  vegan_restaurant: 'vegan',
  brunch_restaurant: 'brunch',
  breakfast_restaurant: 'brunch',
};

/** The cuisine group of a restaurant's primaryType, or undefined. */
export function restaurantSubcategoryFor(
  primaryType: string | undefined,
): RestaurantSubcategory | undefined {
  if (!primaryType || !Object.hasOwn(RESTAURANT_SUBCATEGORY_BY_PRIMARY_TYPE, primaryType)) {
    return undefined;
  }
  return RESTAURANT_SUBCATEGORY_BY_PRIMARY_TYPE[primaryType];
}

/**
 * Extra Nearby Search requests for restaurants, one per common cuisine, so popular
 * places of one cuisine do not take all 20 slots. Loaded only on demand (the
 * "מסעדות" chip), not on page open. All Table A types.
 */
export const RESTAURANT_CUISINE_SEARCHES: readonly (readonly string[])[] = [
  ['fine_dining_restaurant'],
  ['italian_restaurant'],
  [
    'asian_restaurant',
    'chinese_restaurant',
    'thai_restaurant',
    'vietnamese_restaurant',
    'korean_restaurant',
    'japanese_restaurant',
  ],
  ['sushi_restaurant'],
  ['middle_eastern_restaurant', 'lebanese_restaurant', 'turkish_restaurant'],
  ['hamburger_restaurant'],
  ['vegetarian_restaurant'],
  ['vegan_restaurant'],
];

/** Interests searched when the trip has none: a broad mix, without the cuisine requests. */
export const DEFAULT_SEARCH_INTERESTS: readonly TripInterest[] = [
  'museums',
  'history_sites',
  'architecture',
  'scenic_views',
  'nature',
  'local_markets',
  'restaurants',
  'coffee_and_cafes',
  'bars_and_cocktails',
  'shopping',
];

/** The interests a search covers: the trip's, or the default mix when it has none. */
export function effectiveInterests(interests: readonly TripInterest[]): readonly TripInterest[] {
  return interests.length > 0 ? interests : DEFAULT_SEARCH_INTERESTS;
}

/**
 * The Nearby Search requests for a page open: one per interest (interests with the
 * same type list share one request). Each list is one request's includedTypes.
 */
export function searchPlanFor(interests: readonly TripInterest[]): string[][] {
  return uniquePlan(
    effectiveInterests(interests).map((i) => [...GOOGLE_SEARCH_TYPES_BY_INTEREST[i]]),
  );
}

/** The on-demand cuisine requests, or none when the search has no "restaurants". */
export function cuisinePlanFor(interests: readonly TripInterest[]): string[][] {
  return effectiveInterests(interests).includes('restaurants')
    ? uniquePlan(RESTAURANT_CUISINE_SEARCHES.map((types) => [...types]))
    : [];
}

function uniquePlan(plan: string[][]): string[][] {
  const seen = new Set<string>();
  return plan.filter((types) => {
    const key = [...types].sort().join(',');
    if (types.length === 0 || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Most requests on page open (a trip with every interest). */
export const MAX_REQUESTS_PAGE_OPEN = searchPlanFor(TRIP_INTERESTS).length;

/** Requests when the "מסעדות" chip is first selected. */
export const CUISINE_REQUESTS = RESTAURANT_CUISINE_SEARCHES.length;
