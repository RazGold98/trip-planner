/**
 * The timeline's place thumbnails, per page session: one request per place at a time,
 * the answer kept for a few minutes (Google's image address is temporary; photo names
 * never reach the page), and no request at all once the server says the feature is off.
 */

export type PhotoCredit = { displayName: string; uri?: string };
/** A Wikimedia Commons photo's credit: author and license (with links, kept for later use). */
export type WikimediaCredit = {
  author: string;
  license: string;
  licenseUrl: string | null;
  sourceUrl: string;
};
export type Thumbnail =
  | { source: 'google'; url: string; attributions: PhotoCredit[] }
  | { source: 'wikimedia'; url: string; credit: WikimediaCredit };

/** GET /trips/:id/places/:placeId/thumbnail (an older server sends no source: Google). */
export type ThumbnailResponse =
  | ({ available: true } & Thumbnail)
  | { available: true; source?: undefined; url: string; attributions: PhotoCredit[] }
  | { available: false; reason: 'OFF' | 'NONE' | 'DAILY_LIMIT' | 'NOT_AVAILABLE' };

/** As long as the server keeps it (its temporary address is reused that long). */
export const THUMBNAIL_TTL_MS = 5 * 60 * 1000;

type Entry = { expiresAt: number; value: Thumbnail | null };

export function createThumbnailCache(
  fetchThumbnail: (token: string, tripId: string, placeId: string) => Promise<ThumbnailResponse>,
  now: () => number = Date.now,
) {
  const done = new Map<string, Entry>();
  const pending = new Map<string, Promise<Thumbnail | null>>();
  let off = false;

  /** The kept answer: a thumbnail, null (none), or undefined (not asked yet or expired). */
  function peek(tripId: string, placeId: string): Thumbnail | null | undefined {
    if (off) return null;
    const entry = done.get(`${tripId}|${placeId}`);
    return entry && entry.expiresAt > now() ? entry.value : undefined;
  }

  function get(token: string, tripId: string, placeId: string): Promise<Thumbnail | null> {
    const known = peek(tripId, placeId);
    if (known !== undefined) return Promise.resolve(known);
    const key = `${tripId}|${placeId}`;
    const running = pending.get(key);
    if (running) return running;
    const promise = fetchThumbnail(token, tripId, placeId)
      .then((response): Thumbnail | null => {
        if (response.available) {
          const value: Thumbnail =
            response.source === 'wikimedia'
              ? { source: 'wikimedia', url: response.url, credit: response.credit }
              : { source: 'google', url: response.url, attributions: response.attributions };
          done.set(key, { expiresAt: now() + THUMBNAIL_TTL_MS, value });
          return value;
        }
        if (response.reason === 'OFF') off = true;
        // "No photo" is kept like a photo; a limit or a failure may pass, so it is not.
        if (response.reason === 'NONE') {
          done.set(key, { expiresAt: now() + THUMBNAIL_TTL_MS, value: null });
        }
        return null;
      })
      .catch(() => null)
      .finally(() => pending.delete(key));
    pending.set(key, promise);
    return promise;
  }

  return { get, peek, isOff: () => off };
}

/**
 * The credit shown under a photo, after "צילום:": Google's authors, or the Wikimedia
 * author and license (as destination photos credit them).
 */
export function thumbnailCredit(thumbnail: Thumbnail): { author: string; license?: string } {
  if (thumbnail.source === 'wikimedia') {
    return { author: thumbnail.credit.author, license: thumbnail.credit.license };
  }
  return { author: thumbnail.attributions.map((author) => author.displayName).join(', ') };
}
