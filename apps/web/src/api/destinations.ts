import { type DestinationImageParams, destinationImageQuery } from '../utils/destination-image';
import { ApiError, apiRequest } from './request';

/** One city suggestion: main text = the city, secondary = region / country (Hebrew). */
export type DestinationSuggestion = { placeId: string; mainText: string; secondaryText: string };

/** The picked city, as stored on the trip (English names when Google has them). */
export type CanonicalDestination = {
  placeId: string;
  cityHe: string;
  cityEn?: string;
  countryHe: string;
  countryEn?: string;
  countryCode?: string;
  lat: number;
  lng: number;
};

/** Up to 5 cities matching `input` (2..80 characters). All calls of one search share `sessionToken`. */
export function searchDestinations(
  token: string,
  input: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<DestinationSuggestion[]> {
  const params = new URLSearchParams({ input, sessionToken });
  return apiRequest<DestinationSuggestion[]>(
    `/places/destinations/autocomplete?${params.toString()}`,
    { token, signal },
  );
}

/** The picked city's canonical names and coordinates. Ends the session. */
export function resolveDestination(
  token: string,
  placeId: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<CanonicalDestination> {
  const params = new URLSearchParams({ sessionToken });
  return apiRequest<CanonicalDestination>(
    `/places/destinations/${encodeURIComponent(placeId)}?${params.toString()}`,
    { token, signal },
  );
}

/** A freely licensed photo of a destination (Wikimedia Commons), from GET /destinations/image. */
export type DestinationImage = {
  url: string;
  width: number;
  height: number;
  author: string;
  license: string;
  licenseUrl: string | null;
  sourceUrl: string;
  title: string;
};

/** At most this many photo lookups run at once (cards on the home page share the queue). */
const MAX_CONCURRENT = 3;

/** The API allows 30 lookups a minute per user; stay under it with room to spare. */
const MAX_PER_MINUTE = 25;
const MINUTE_MS = 60_000;

/** One lookup per destination per session: the promise is shared by every caller. */
const cache = new Map<string, Promise<DestinationImage | null>>();
let running = 0;
const queue: (() => void)[] = [];
/** Start times of recent lookups, and a pause after the API answered 429. */
const recent: number[] = [];
let pausedUntil = 0;

/** true when one more lookup now stays under the per-minute limit (and records it). */
function takeBudget(now: number): boolean {
  if (now < pausedUntil) return false;
  while (recent.length > 0 && now - recent[0] >= MINUTE_MS) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return false;
  recent.push(now);
  return true;
}

async function withSlot<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => queue.push(resolve));
  }
  running += 1;
  try {
    return await task();
  } finally {
    running -= 1;
    queue.shift()?.();
  }
}

/**
 * The destination's photo, or null when there is none (404) or the request failed.
 * Never throws: the photo is decoration. A 404 is remembered for the session; a
 * failure is not, so a later visit can try again.
 */
export function getDestinationImage(
  token: string,
  request: DestinationImageParams,
): Promise<DestinationImage | null> {
  const query = destinationImageQuery(request);
  const k = query.toLowerCase();
  const cached = cache.get(k);
  if (cached) return cached;

  const promise = withSlot(() => {
    // Over the budget (or paused after a 429): no request, the card stays flat.
    if (!takeBudget(Date.now())) {
      return Promise.reject(new ApiError(429, 'Photo lookups paused'));
    }
    return apiRequest<DestinationImage>(`/destinations/image?${query}`, { token });
  }).catch((err: unknown) => {
    if (err instanceof ApiError && err.status === 429) pausedUntil = Date.now() + MINUTE_MS;
    if (!(err instanceof ApiError && err.status === 404)) cache.delete(k);
    return null;
  });
  cache.set(k, promise);
  return promise;
}
