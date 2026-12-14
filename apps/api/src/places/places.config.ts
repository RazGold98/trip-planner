import type { ConfigService } from '@nestjs/config';

export const PLACES_PROVIDERS = ['fake', 'google'] as const;
export type PlacesProviderName = (typeof PLACES_PROVIDERS)[number];

/**
 * Nearby Search Pro is free up to 5,000 requests a month, then about $0.032 per request.
 * 150 a day (~4,500 a month) stays inside the free tier.
 */
export const DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY = 150;

/**
 * Place details (on click) are billed at "Place Details Enterprise + Atmosphere"
 * ($25 per 1000 after 1,000 free a month): a separate, small daily cap.
 */
export const DEFAULT_GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY = 30;

/**
 * Restoring saved schedule places (Place Details Pro: $17 per 1000 after 5,000 free a
 * month): one lookup per place, only for places the server no longer has in memory.
 */
export const DEFAULT_GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY = 40;

/**
 * The bank's search box ("find a place by name": one Text Search per search, cached 10
 * minutes). Its own small cap, on top of the shared daily cap.
 */
export const DEFAULT_GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY = 60;

/**
 * The trip form's destination search: Autocomplete (New) requests (free when the session
 * ends with a details request) and the Essentials details of the picked city.
 */
export const DEFAULT_GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY = 200;

/** Place photos ("Place Details Photos", $7 per 1000 after 1,000 free a month). */
export const DEFAULT_GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY = 80;

/**
 * Timeline thumbnails (TIMELINE_PLACE_PHOTOS=on): one first photo per scheduled place. Each
 * is a photos-only Place Details call (Essentials IDs Only, no charge) plus one small Place
 * Details Photos image ($7 per 1000 after 1,000 free a month, shared with the details
 * window's photos). Counted once per thumbnail.
 */
export const DEFAULT_GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY = 30;

/** Places settings read from env, with defaults. env.validation.ts has already checked them. */
export type PlacesConfig = {
  provider: PlacesProviderName;
  /** Never log this. */
  googleKey: string | undefined;
  googleMaxRequestsPerDay: number;
  /**
   * Off by default. Rating and opening hours are billed at a higher SKU than
   * the basic fields, so turn this on only after checking cost and terms.
   */
  googleIncludeRatingAndHours: boolean;
  /**
   * Daily cap on place-details lookups (they also count against googleMaxRequestsPerDay).
   * GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY, or the old GOOGLE_HOURS_MAX_REQUESTS_PER_DAY.
   */
  googleDetailsMaxRequestsPerDay: number;
  /** Daily cap on photo lookups (also counted in googleMaxRequestsPerDay). */
  googlePhotosMaxRequestsPerDay: number;
  /** TIMELINE_PLACE_PHOTOS=on: timeline thumbnails from Google (default off). */
  timelinePlacePhotos: boolean;
  /** GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY: timeline thumbnails (also in the shared cap). */
  googleThumbnailsMaxRequestsPerDay: number;
  /** Daily cap on schedule place lookups (also counted in googleMaxRequestsPerDay). */
  googleResolveMaxRequestsPerDay: number;
  /** GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY: the bank search box (also in the shared cap). */
  googlePlaceSearchMaxRequestsPerDay: number;
  /** GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY: destination search and its details (also shared). */
  googleAutocompleteMaxRequestsPerDay: number;
};

export function readPlacesConfig(config: ConfigService): PlacesConfig {
  const provider = config.get<string>('PLACES_PROVIDER')?.trim() || 'fake';
  const key = config.get<string>('GOOGLE_MAPS_SERVER_KEY')?.trim();
  const cap = Number(config.get<string | number>('GOOGLE_MAX_REQUESTS_PER_DAY'));
  const positive = (value: unknown, fallback: number) => {
    const n = Number(value);
    return value !== undefined &&
      value !== null &&
      String(value).trim() !== '' &&
      Number.isInteger(n) &&
      n > 0
      ? n
      : fallback;
  };
  // The new name wins; the old name (stage 3.3) still works.
  const detailsCap =
    config.get('GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY') ??
    config.get('GOOGLE_HOURS_MAX_REQUESTS_PER_DAY');

  return {
    provider: provider === 'google' ? 'google' : 'fake',
    googleKey: key || undefined,
    googleMaxRequestsPerDay:
      Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY,
    googleIncludeRatingAndHours:
      String(config.get('GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS') ?? '').trim() === 'true',
    googleDetailsMaxRequestsPerDay: positive(
      detailsCap,
      DEFAULT_GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY,
    ),
    googleResolveMaxRequestsPerDay: positive(
      config.get('GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY'),
      DEFAULT_GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY,
    ),
    googlePhotosMaxRequestsPerDay: positive(
      config.get('GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY'),
      DEFAULT_GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY,
    ),
    timelinePlacePhotos: String(config.get('TIMELINE_PLACE_PHOTOS') ?? '').trim() === 'on',
    googleThumbnailsMaxRequestsPerDay: positive(
      config.get('GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY'),
      DEFAULT_GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY,
    ),
    googlePlaceSearchMaxRequestsPerDay: positive(
      config.get('GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY'),
      DEFAULT_GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY,
    ),
    googleAutocompleteMaxRequestsPerDay: positive(
      config.get('GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY'),
      DEFAULT_GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY,
    ),
  };
}
