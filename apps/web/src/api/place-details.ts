import { createThumbnailCache, type ThumbnailResponse } from '../utils/place-thumbnails';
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

type Periods = NonNullable<Extract<PlaceDetailsResponse, { available: true }>['periods']>;
/**
 * Opening hours of the places whose window was opened in this page session (memory only,
 * never saved): the schedule rows read them, and never ask for hours themselves.
 */
const knownPeriods = new Map<string, Periods>();
const periodListeners = new Set<() => void>();

export function subscribeKnownPeriods(listener: () => void): () => void {
  periodListeners.add(listener);
  return () => periodListeners.delete(listener);
}

/** The hours already loaded for a place (undefined: not loaded, or none). */
export function knownPlacePeriods(tripId: string, placeId: string): Periods | undefined {
  return knownPeriods.get(`${tripId}|${placeId}`);
}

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
  promise.then(
    (result) => {
      if (!result.available || !result.periods?.length) return;
      knownPeriods.set(key, result.periods);
      for (const listener of periodListeners) listener();
    },
    () => detailsCache.delete(key),
  );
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

/** The timeline's thumbnails (a session cache; nothing once the server says it is off). */
export const placeThumbnails = createThumbnailCache((token, tripId, placeId) =>
  apiRequest<ThumbnailResponse>(
    `/trips/${encodeURIComponent(tripId)}/places/${encodeURIComponent(placeId)}/thumbnail`,
    { token },
  ),
);
