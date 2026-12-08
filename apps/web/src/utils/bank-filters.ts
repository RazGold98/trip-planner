import type { Place } from '../api/trips';

/** Minimum rating filter: everything, or only places rated at least 4.0 / 4.5. */
export type MinRating = 'all' | '4' | '4.5';
/** Card order: as loaded, nearest first, or best rated first. */
export type BankSort = 'default' | 'distance' | 'rating';

export const MIN_RATING_OPTIONS: readonly { value: MinRating; label: string }[] = [
  { value: 'all', label: 'הכול' },
  { value: '4', label: '4.0 ומעלה' },
  { value: '4.5', label: '4.5 ומעלה' },
];

export const SORT_OPTIONS: readonly { value: BankSort; label: string }[] = [
  { value: 'default', label: 'סדר רגיל' },
  { value: 'distance', label: 'הקרובים קודם' },
  { value: 'rating', label: 'הדירוג הגבוה קודם' },
];

export const BANK_FILTER_TEXTS = {
  minRating: 'דירוג מינימלי',
  minRatingTooltip:
    'מקומות בלי דירוג ב-Google מוצגים רק כשבוחרים "הכול". כשבוחרים דירוג מינימלי הם מוסתרים.',
  sort: 'מיון',
  noneMatch: 'אין מקומות בדירוג הזה ברדיוס הזה. נסו דירוג נמוך יותר או רדיוס גדול יותר',
} as const;

export function isMinRating(value: string): value is MinRating {
  return MIN_RATING_OPTIONS.some((option) => option.value === value);
}

export function isBankSort(value: string): value is BankSort {
  return SORT_OPTIONS.some((option) => option.value === value);
}

/** True when the place passes the filter; an unrated place passes only "all". */
export function passesMinRating(place: Pick<Place, 'rating'>, min: MinRating): boolean {
  if (min === 'all') return true;
  return place.rating !== undefined && place.rating >= Number(min);
}

export function filterByRating<T extends Pick<Place, 'rating'>>(
  places: readonly T[],
  min: MinRating,
): T[] {
  return min === 'all' ? [...places] : places.filter((place) => passesMinRating(place, min));
}

type Sortable = Pick<Place, 'rating' | 'userRatingCount' | 'distanceMeters'>;

/** Best rated first; unrated places last; then more ratings, then nearer. */
export function byRating(a: Sortable, b: Sortable): number {
  const ratingDiff = (b.rating ?? -1) - (a.rating ?? -1);
  if (ratingDiff !== 0) return ratingDiff;
  const countDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0);
  if (countDiff !== 0) return countDiff;
  return a.distanceMeters - b.distanceMeters;
}

/** A sorted copy ("default" keeps the loaded order). The sort is stable. */
export function sortPlaces<T extends Sortable>(places: readonly T[], sort: BankSort): T[] {
  if (sort === 'distance') return [...places].sort((a, b) => a.distanceMeters - b.distanceMeters);
  if (sort === 'rating') return [...places].sort(byRating);
  return [...places];
}

/**
 * [key, count] pairs: the keys found in `all` (so a chip does not disappear when a filter
 * empties it), counted over `counted` (the filtered list), in `order` (unknown keys last).
 */
export function countBy<T>(
  all: readonly T[],
  keyOf: (item: T) => string | undefined,
  order: readonly string[],
  counted: readonly T[] = all,
): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of all) {
    const key = keyOf(item);
    if (key && !counts.has(key)) counts.set(key, 0);
  }
  for (const item of counted) {
    const key = keyOf(item);
    if (key && counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rank = (key: string) => {
    const index = order.indexOf(key);
    return index === -1 ? order.length : index;
  };
  return [...counts.entries()].sort(([a], [b]) => rank(a) - rank(b));
}
