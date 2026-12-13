import type { Place } from '../api/trips';

/**
 * The places of one category, or all of them when category is 'all'.
 * With a subcategory (e.g. 'sushi' under 'restaurants'), only that cuisine;
 * undefined or 'all' keeps the whole category.
 */
export function filterPlaces(places: Place[], category: string, subcategory?: string): Place[] {
  if (category === 'all') {
    return places;
  }
  const inCategory = places.filter((place) => place.category === category);
  if (subcategory === undefined || subcategory === 'all') {
    return inCategory;
  }
  return inCategory.filter((place) => place.subcategory === subcategory);
}

/** Directions in Google Maps to a position ("נווט"): a plain link, no API call. */
export function directionsUrl(point: { lat: number; lng: number }): string {
  const params = new URLSearchParams({ api: '1', destination: `${point.lat},${point.lng}` });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** Google Maps link: by place id for Google places, otherwise by coordinates. */
export function mapsUrl(place: Place): string {
  const params = new URLSearchParams({ api: '1', query: `${place.lat},${place.lng}` });
  if (place.source === 'google') params.set('query_place_id', place.id);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}
