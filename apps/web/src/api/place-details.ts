import { apiRequest } from './request';

export type HoursPoint = { day: number; hour: number; minute: number };
export type PhotoAttribution = { displayName: string; uri?: string };
export type PlacePhoto = {
  index: number;
  widthPx: number;
  heightPx: number;
  attributions: PhotoAttribution[];
};

/** GET /trips/:tripId/places/:placeId/details */
export type PlaceDetailsResponse =
  | {
      available: true;
      summary?: string;
      weekdayDescriptions?: string[];
      periods?: { open: HoursPoint; close?: HoursPoint }[];
      utcOffsetMinutes?: number;
      websiteUri?: string;
      phone?: string;
      rating?: number;
      ratingCount?: number;
      googleMapsUri?: string;
      photos?: PlacePhoto[];
    }
  | { available: false; reason: 'DAILY_LIMIT' | 'NOT_AVAILABLE'; message: string };

/** One request per place per page session (a failed request is not kept). */
const detailsCache = new Map<string, Promise<PlaceDetailsResponse>>();
const photoCache = new Map<string, Promise<string | null>>();

export function getPlaceDetails(
  token: string,
  tripId: string,
  placeId: string,
): Promise<PlaceDetailsResponse> {
  const key = `${tripId}|${placeId}`;
  const cached = detailsCache.get(key);
  if (cached) return cached;
  const promise = apiRequest<PlaceDetailsResponse>(
    `/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}/details`,
    { token },
  );
  detailsCache.set(key, promise);
  promise.catch(() => detailsCache.delete(key));
  return promise;
}

/** A temporary image address for one photo, or null (none, limit, or an error). */
export function getPlacePhotoUrl(
  token: string,
  tripId: string,
  placeId: string,
  index: number,
): Promise<string | null> {
  const key = `${tripId}|${placeId}|${index}`;
  const cached = photoCache.get(key);
  if (cached) return cached;
  const promise = apiRequest<{ url: string }>(
    `/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}/photos/${index}`,
    { token },
  )
    .then(({ url }) => url)
    .catch(() => {
      photoCache.delete(key);
      return null;
    });
  photoCache.set(key, promise);
  return promise;
}
