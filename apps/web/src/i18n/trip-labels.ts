/** Hebrew labels for the trip purpose and interest values from GET /trips/options. */

const PURPOSE_LABELS: Record<string, string> = {
  relaxed: 'חופשה רגועה',
  adventure: 'הרפתקאות',
  food: 'אוכל',
  culture: 'תרבות',
  family: 'משפחה',
  romantic: 'רומנטיקה',
  bachelor_party: 'מסיבת רווקים',
  bachelorette_party: 'מסיבת רווקות',
  friends_party_trip: 'טיול חברים למסיבות',
  couples_getaway: 'חופשה זוגית',
  business: 'עסקים',
  friends: 'חברים',
  solo: 'לבד',
};

const INTEREST_LABELS: Record<string, string> = {
  museums: 'מוזיאונים',
  history_sites: 'אתרים היסטוריים',
  architecture: 'אדריכלות',
  art_galleries: 'גלריות אמנות',
  local_markets: 'שווקים מקומיים',
  nature: 'טבע',
  hiking: 'טיולים רגליים',
  beaches: 'חופים',
  water_sports: 'ספורט ימי',
  scenic_views: 'נקודות תצפית',
  restaurants: 'מסעדות',
  street_food: 'אוכל רחוב',
  coffee_and_cafes: 'בתי קפה',
  wine_tasting: 'טעימות יין',
  craft_beer_and_pubs: 'בירה ופאבים',
  nightlife: 'חיי לילה',
  clubs: 'מועדונים',
  bars_and_cocktails: 'ברים וקוקטיילים',
  live_music: 'מוזיקה חיה',
  casinos: 'קזינו',
  shopping: 'קניות',
  spa_and_wellness: 'ספא ורווחה',
  theme_parks: 'פארקי שעשועים',
  sports_events: 'אירועי ספורט',
  photography: 'צילום',
};

/** Hebrew label for a purpose, or the raw key when there is none. */
export function purposeLabel(key: string): string {
  return Object.hasOwn(PURPOSE_LABELS, key) ? PURPOSE_LABELS[key] : key;
}

/** Hebrew label for an interest, or the raw key when there is none. */
export function interestLabel(key: string): string {
  return Object.hasOwn(INTEREST_LABELS, key) ? INTEREST_LABELS[key] : key;
}

/** Cuisine groups of restaurants (Place.subcategory), in chip order. */
export const RESTAURANT_SUBCATEGORY_ORDER = [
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

const RESTAURANT_SUBCATEGORY_LABELS: Record<string, string> = {
  fine_dining: 'מסעדות שף',
  italian: 'איטלקי',
  pizza: 'פיצה',
  asian: 'אסייתי',
  japanese: 'יפני',
  sushi: 'סושי',
  ramen: 'ראמן',
  indian: 'הודי',
  middle_eastern: 'מזרח תיכוני',
  mediterranean: 'ים תיכוני',
  mexican: 'מקסיקני',
  french: 'צרפתי',
  american: 'אמריקאי',
  steak: 'בשרים וגריל',
  seafood: 'דגים ופירות ים',
  burger: 'המבורגר',
  fast_food: 'מזון מהיר',
  vegetarian: 'צמחוני',
  vegan: 'טבעוני',
  brunch: 'בראנץ׳ וארוחת בוקר',
};

/** Hebrew label for a restaurant cuisine group, or the raw key when there is none. */
export function restaurantSubcategoryLabel(key: string): string {
  return Object.hasOwn(RESTAURANT_SUBCATEGORY_LABELS, key)
    ? RESTAURANT_SUBCATEGORY_LABELS[key]
    : key;
}

/** One place of each interest, in the singular ("מוזיאון", not "מוזיאונים"). */
const PLACE_KIND_LABELS: Record<string, string> = {
  museums: 'מוזיאון',
  history_sites: 'אתר היסטורי',
  architecture: 'אתר אדריכלי',
  art_galleries: 'גלריה',
  local_markets: 'שוק',
  nature: 'אתר טבע',
  hiking: 'מסלול הליכה',
  beaches: 'חוף',
  water_sports: 'ספורט ימי',
  scenic_views: 'נקודת תצפית',
  restaurants: 'מסעדה',
  street_food: 'אוכל רחוב',
  coffee_and_cafes: 'בית קפה',
  wine_tasting: 'טעימות יין',
  craft_beer_and_pubs: 'פאב',
  nightlife: 'חיי לילה',
  clubs: 'מועדון',
  bars_and_cocktails: 'בר',
  live_music: 'מוזיקה חיה',
  casinos: 'קזינו',
  shopping: 'קניות',
  spa_and_wellness: 'ספא',
  theme_parks: 'פארק שעשועים',
  sports_events: 'ספורט',
  photography: 'נקודת צילום',
};

/** A restaurant by its cuisine group ("מסעדה איטלקית"). */
const RESTAURANT_KIND_LABELS: Record<string, string> = {
  fine_dining: 'מסעדת שף',
  italian: 'מסעדה איטלקית',
  pizza: 'פיצרייה',
  asian: 'מסעדה אסייתית',
  japanese: 'מסעדה יפנית',
  sushi: 'מסעדת סושי',
  ramen: 'מסעדת ראמן',
  indian: 'מסעדה הודית',
  middle_eastern: 'מסעדה מזרח תיכונית',
  mediterranean: 'מסעדה ים תיכונית',
  mexican: 'מסעדה מקסיקנית',
  french: 'מסעדה צרפתית',
  american: 'מסעדה אמריקאית',
  steak: 'מסעדת בשרים',
  seafood: 'מסעדת דגים',
  burger: 'המבורגרייה',
  fast_food: 'מזון מהיר',
  vegetarian: 'מסעדה צמחונית',
  vegan: 'מסעדה טבעונית',
  brunch: 'מקום לבראנץ׳',
};

/**
 * A short natural label for one place: "מסעדה איטלקית", "בית קפה", "מוזיאון". A
 * restaurant with an unknown cuisine is "מסעדה"; an unknown category keeps its interest
 * label (or the raw key).
 */
export function placeKindLabel(category: string, subcategory?: string): string {
  if (
    category === 'restaurants' &&
    subcategory &&
    Object.hasOwn(RESTAURANT_KIND_LABELS, subcategory)
  ) {
    return RESTAURANT_KIND_LABELS[subcategory];
  }
  return Object.hasOwn(PLACE_KIND_LABELS, category)
    ? PLACE_KIND_LABELS[category]
    : interestLabel(category);
}

export type InterestGroup = { key: string; label: string; interests: string[] };

/** Same grouping as TRIP_INTERESTS on the server. */
export const interestGroups: readonly InterestGroup[] = [
  {
    key: 'sights',
    label: 'אתרים ותרבות',
    interests: ['museums', 'history_sites', 'architecture', 'art_galleries', 'local_markets'],
  },
  {
    key: 'outdoors',
    label: 'טבע ושטח',
    interests: ['nature', 'hiking', 'beaches', 'water_sports', 'scenic_views'],
  },
  {
    key: 'food',
    label: 'אוכל ושתייה',
    interests: [
      'restaurants',
      'street_food',
      'coffee_and_cafes',
      'wine_tasting',
      'craft_beer_and_pubs',
    ],
  },
  {
    key: 'nightlife',
    label: 'חיי לילה ובילויים',
    interests: ['nightlife', 'clubs', 'bars_and_cocktails', 'live_music', 'casinos'],
  },
  {
    key: 'other',
    label: 'אחר',
    interests: ['shopping', 'spa_and_wellness', 'theme_parks', 'sports_events', 'photography'],
  },
];

/**
 * Groups the interests the server sent, in server order inside each group.
 * Interests that no group knows go under "אחר". Empty groups are left out.
 */
export function groupInterests(available: readonly string[]): InterestGroup[] {
  const known = new Set(interestGroups.flatMap((group) => group.interests));
  const unknown = available.filter((key) => !known.has(key));

  return interestGroups
    .map((group) => ({
      ...group,
      interests: [
        ...available.filter((key) => group.interests.includes(key)),
        ...(group.key === 'other' ? unknown : []),
      ],
    }))
    .filter((group) => group.interests.length > 0);
}
