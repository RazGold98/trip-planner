import type { TripInterest } from '../trips/trip-options';

/**
 * Categories where a Wikimedia photo of the exact place is likely: sights, museums,
 * history, architecture, parks and nature, viewpoints, markets. Restaurants, cafés, bars,
 * clubs, shops, spas and the rest go straight to Google.
 */
export const WIKIMEDIA_PHOTO_CATEGORIES: ReadonlySet<TripInterest> = new Set<TripInterest>([
  'museums',
  'history_sites',
  'architecture',
  'art_galleries',
  'local_markets',
  'nature',
  'hiking',
  'beaches',
  'scenic_views',
  'photography',
]);

export function isWikimediaPhotoCategory(category: string): boolean {
  return WIKIMEDIA_PHOTO_CATEGORIES.has(category as TripInterest);
}
