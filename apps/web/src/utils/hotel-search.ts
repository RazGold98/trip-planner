/** A point: the trip's destination center. */
export type LatLng = { lat: number; lng: number };

/**
 * The query string of GET /places/hotels/autocomplete. With `near` it carries lat and lng,
 * so the API suggests only hotels around the destination; without it, hotels from anywhere.
 */
export function hotelSearchQuery(
  input: string,
  sessionToken: string,
  near?: LatLng | null,
): string {
  const params = new URLSearchParams({ input, sessionToken, lang: 'he' });
  if (near) {
    params.set('lat', String(near.lat));
    params.set('lng', String(near.lng));
  }
  return params.toString();
}
