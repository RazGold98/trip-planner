import type { RestaurantSubcategory } from '../places/google-type-map';
import type { TripInterest } from '../trips/trip-options';

/** What a place is, in one short Hebrew noun phrase (singular), per interest. */
export const PLACE_NOUNS: Record<TripInterest, string> = {
  museums: 'מוזיאון',
  history_sites: 'אתר היסטורי',
  architecture: 'אתר אדריכלי',
  art_galleries: 'גלריית אמנות',
  local_markets: 'שוק מקומי',
  nature: 'אתר טבע',
  hiking: 'מסלול הליכה',
  beaches: 'חוף',
  water_sports: 'מקום לספורט ימי',
  scenic_views: 'נקודת תצפית',
  restaurants: 'מסעדה',
  street_food: 'מקום לאוכל רחוב',
  coffee_and_cafes: 'בית קפה',
  wine_tasting: 'מקום לטעימות יין',
  craft_beer_and_pubs: 'פאב',
  nightlife: 'מקום בילוי לילי',
  clubs: 'מועדון',
  bars_and_cocktails: 'בר',
  live_music: 'מקום להופעות חיות',
  casinos: 'קזינו',
  shopping: 'מקום לקניות',
  spa_and_wellness: 'ספא',
  theme_parks: 'פארק שעשועים',
  sports_events: 'מקום לאירועי ספורט',
  photography: 'מקום לצילום',
};

/** Restaurants with a known cuisine (from Google's primaryType). */
export const RESTAURANT_NOUNS: Record<RestaurantSubcategory, string> = {
  fine_dining: 'מסעדת שף',
  italian: 'מסעדה איטלקית',
  pizza: 'מסעדת פיצה',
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
  seafood: 'מסעדת דגים ופירות ים',
  burger: 'מסעדת המבורגרים',
  fast_food: 'מסעדת מזון מהיר',
  vegetarian: 'מסעדה צמחונית',
  vegan: 'מסעדה טבעונית',
  brunch: 'מקום לבראנץ׳ וארוחת בוקר',
};

export type DescribablePlace = {
  category: string;
  subcategory?: string;
  distanceMeters: number;
};

/** The noun phrase for a place: the cuisine for restaurants when known, else the category. */
export function placeNoun(place: Pick<DescribablePlace, 'category' | 'subcategory'>): string {
  if (
    place.category === 'restaurants' &&
    place.subcategory &&
    place.subcategory in RESTAURANT_NOUNS
  ) {
    return RESTAURANT_NOUNS[place.subcategory as RestaurantSubcategory];
  }
  return PLACE_NOUNS[place.category as TripInterest] ?? 'מקום';
}

/**
 * Distance exactly as the cards show it (apps/web/src/utils/format.ts): whole meters
 * under 1 km ("362 מ'"), km with one decimal from 1 km, no ".0" ("1.2 ק"מ", "3 ק"מ").
 */
export function formatDistanceHe(meters: number): string {
  const rounded = Math.round(meters);
  if (rounded < 1000) return `${rounded} מ'`;
  return `${Number((meters / 1000).toFixed(1))} ק"מ`;
}

/** The always-true description: "בית קפה במרחק 362 מ' מהמלון". */
export function templateDescription(place: DescribablePlace): string {
  return `${placeNoun(place)} במרחק ${formatDistanceHe(place.distanceMeters)} מהמלון`;
}
