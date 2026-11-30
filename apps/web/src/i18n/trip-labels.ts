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
  street_food: 'אוכל רחוב',
  fine_dining: 'מסעדות שף',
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
      'street_food',
      'fine_dining',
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
