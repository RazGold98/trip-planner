import { Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common';
import { capReachedWarning, type OncePerDayWarning, utcDay } from '../common/daily-warning';
import { ConfigService } from '@nestjs/config';
import { GoogleApiClient } from './google-api.client';
import { PLACE_DETAILS_URL } from './hotel-autocomplete.service';
import { readPlacesConfig } from './places.config';

/**
 * Details of ONE place, on demand (after the user clicks a card): Google's summary,
 * opening hours, contact, rating, Maps link and photos. Never for lists, never in bulk.
 *
 * Billing (Place Details (New) docs, checked 2026-12-04): editorialSummary is the
 * "Enterprise + Atmosphere" SKU, so each request is billed at that tier; hours,
 * website, phone and rating are Enterprise; utcOffsetMinutes and googleMapsUri are Pro;
 * photos are "Essentials IDs Only". Photo images are a separate SKU (Place Details
 * Photos). Each has its own small daily cap here, on top of the shared Google cap.
 * Everything is kept in memory for a few minutes only; nothing is stored.
 */

/** Exactly these fields (no id: we already know it). */
export const DETAILS_FIELD_MASK = [
  'editorialSummary',
  'regularOpeningHours',
  'utcOffsetMinutes',
  'websiteUri',
  'internationalPhoneNumber',
  'rating',
  'userRatingCount',
  'googleMapsUri',
  'photos',
].join(',');

/**
 * Timeline thumbnails: a photos-only details request, so it is billed as Place Details
 * Essentials (IDs Only), never at DETAILS_FIELD_MASK's Enterprise tier.
 */
export const THUMBNAIL_FIELD_MASK = 'photos';
/** About twice the largest thumbnail (114px wide), for sharp phone screens. */
export const THUMBNAIL_MAX_WIDTH_PX = 240;

export const DETAILS_LANGUAGE = 'he';
export const DETAILS_CACHE_TTL_MS = 10 * 60 * 1000;
/** Google's temporary photo address is reused for a few minutes only. */
export const PHOTO_URL_CACHE_TTL_MS = 5 * 60 * 1000;
export const MAX_PHOTOS = 4;
export const PHOTO_MAX_WIDTH_PX = 800;
const CACHE_MAX_ENTRIES = 300;
export const NO_DETAILS_MESSAGE = 'אין פרטים זמינים כרגע';

/** One open (or close) moment: day 0 = Sunday. */
export type HoursPoint = { day: number; hour: number; minute: number };
export type HoursPeriod = { open: HoursPoint; close?: HoursPoint };

export type PhotoAttribution = { displayName: string; uri?: string };
export type PlacePhoto = {
  index: number;
  widthPx: number;
  heightPx: number;
  attributions: PhotoAttribution[];
};

/** What the browser gets (photo names stay on the server). */
export type PlaceDetails = {
  summary?: string;
  weekdayDescriptions?: string[];
  periods?: HoursPeriod[];
  utcOffsetMinutes?: number;
  websiteUri?: string;
  phone?: string;
  rating?: number;
  ratingCount?: number;
  googleMapsUri?: string;
  photos?: PlacePhoto[];
};

/** A timeline thumbnail: Google's temporary image address and the photo's authors. */
export type PlaceThumbnail = { url: string; attributions: PhotoAttribution[] };

/** Details plus the Google photo names (server only, used by the photo endpoint). */
export type PlaceDetailsRecord = { details: PlaceDetails; photoNames: string[] };

export type PlaceDetailsResponse =
  | ({ available: true } & PlaceDetails)
  | { available: false; reason: 'DAILY_LIMIT' | 'NOT_AVAILABLE'; message: string };

export class DetailsLimitReachedError extends Error {}

/**
 * In-memory daily count (resets at 00:00 UTC). `name` is its setting, for the one warn
 * line a day when the cap is reached.
 */
export class DailyCap {
  private day = '';
  private count = 0;
  private readonly reached: OncePerDayWarning;

  constructor(
    readonly limit: number,
    name: string,
  ) {
    this.reached = capReachedWarning(name, limit);
  }

  consume(): void {
    const today = utcDay();
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
    if (this.count >= this.limit) {
      this.reached.warn(today);
      throw new DetailsLimitReachedError();
    }
    this.count += 1;
  }

  get used(): number {
    return this.day === utcDay() ? this.count : 0;
  }
}

/** Where details come from (Google, or fake sample data). The Nest injection token. */
export abstract class PlaceDetailsSource {
  /** The place's details, or null when Google has none. Throws on limits and errors. */
  abstract getDetails(placeId: string, languageCode: string): Promise<PlaceDetailsRecord | null>;
  /** A temporary image address for a photo name. Throws on limits and errors. */
  abstract getPhotoUrl(photoName: string): Promise<string>;
  /**
   * The place's first photo, small, with its authors (null when it has none). Throws on
   * limits and errors.
   */
  abstract getThumbnail(placeId: string): Promise<PlaceThumbnail | null>;
}

const FAKE_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** A small inline picture (no network) for the fake photos. */
function fakePhotoDataUri(index: number): string {
  const colors = [
    ['#4f46e5', '#93c5fd'],
    ['#0ea5e9', '#a7f3d0'],
    ['#7c3aed', '#fbcfe8'],
  ][index % 3];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${colors[0]}"/><stop offset="1" stop-color="${colors[1]}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="600" cy="170" r="70" fill="#fff" opacity=".5"/><path d="M0 470 220 300l160 120 140-90 280 180v90H0Z" fill="#fff" opacity=".35"/><text x="40" y="560" font-family="sans-serif" font-size="36" fill="#fff">Sample photo ${index + 1}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Fixed sample details for development and tests (no network). */
export class FakePlaceDetailsSource extends PlaceDetailsSource {
  readonly detailCalls: string[] = [];
  readonly photoCalls: string[] = [];
  readonly thumbnailCalls: string[] = [];

  async getDetails(placeId: string): Promise<PlaceDetailsRecord | null> {
    this.detailCalls.push(placeId);
    if (placeId.startsWith('fake-no-details')) return null;
    const photoNames = [0, 1, 2].map((i) => `places/${placeId}/photos/sample-${i}`);
    return {
      photoNames,
      details: {
        summary: 'תיאור לדוגמה מ-Google Maps (נתוני פיתוח בלבד).',
        // Monday first, like Google's weekdayDescriptions.
        weekdayDescriptions: FAKE_DAYS.map((day, i) =>
          i === 6 ? `${day}: Closed` : `${day}: 9:00 AM – 6:00 PM`,
        ),
        periods: [1, 2, 3, 4, 5, 6].map((day) => ({
          open: { day, hour: 9, minute: 0 },
          close: { day, hour: 18, minute: 0 },
        })),
        utcOffsetMinutes: 60,
        websiteUri: 'https://example.com/',
        phone: '+39 06 0000 0000',
        rating: 4.6,
        ratingCount: 1284,
        googleMapsUri: `https://maps.google.com/?cid=${encodeURIComponent(placeId)}`,
        photos: photoNames.map((_, index) => ({
          index,
          widthPx: 1600,
          heightPx: 1200,
          attributions: [{ displayName: `Sample Photographer ${index + 1}` }],
        })),
      },
    };
  }

  async getPhotoUrl(photoName: string): Promise<string> {
    this.photoCalls.push(photoName);
    const index = Number(photoName.split('-').pop());
    return fakePhotoDataUri(Number.isInteger(index) ? index : 0);
  }

  /** No thumbnails in development: the timeline shows its category fallback. */
  async getThumbnail(placeId: string): Promise<PlaceThumbnail | null> {
    this.thumbnailCalls.push(placeId);
    return null;
  }
}

type GoogleDetails = {
  editorialSummary?: { text?: unknown };
  regularOpeningHours?: {
    weekdayDescriptions?: unknown;
    periods?: { open?: Partial<HoursPoint>; close?: Partial<HoursPoint> }[];
  };
  utcOffsetMinutes?: unknown;
  websiteUri?: unknown;
  internationalPhoneNumber?: unknown;
  rating?: unknown;
  userRatingCount?: unknown;
  googleMapsUri?: unknown;
  photos?: {
    name?: unknown;
    widthPx?: unknown;
    heightPx?: unknown;
    authorAttributions?: { displayName?: unknown; uri?: unknown }[];
  }[];
};

/** "places/<id>/photos/<ref>": the only photo names we turn into a request. */
const PHOTO_NAME = /^places\/[A-Za-z0-9_-]+\/photos\/[A-Za-z0-9_-]+$/;
/** Google's temporary photo addresses. */
const PHOTO_URL_HOST = /(^|\.)googleusercontent\.com$/;

/** Place Details (New) and Place Photos (New), each with its own daily cap. */
export class GooglePlaceDetailsSource extends PlaceDetailsSource {
  readonly detailsCap: DailyCap;
  readonly photosCap: DailyCap;
  readonly thumbnailsCap: DailyCap;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    const settings = readPlacesConfig(config);
    this.detailsCap = new DailyCap(
      settings.googleDetailsMaxRequestsPerDay,
      'GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY',
    );
    this.photosCap = new DailyCap(
      settings.googlePhotosMaxRequestsPerDay,
      'GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY',
    );
    this.thumbnailsCap = new DailyCap(
      settings.googleThumbnailsMaxRequestsPerDay,
      'GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY',
    );
  }

  async getDetails(placeId: string, languageCode: string): Promise<PlaceDetailsRecord | null> {
    this.detailsCap.consume();
    const data = await this.google.request<GoogleDetails>({
      label: 'places:details',
      url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
      method: 'GET',
      keyIn: 'header',
      query: { languageCode },
      fieldMask: DETAILS_FIELD_MASK,
    });
    return toRecord(data);
  }

  async getPhotoUrl(photoName: string): Promise<string> {
    if (!PHOTO_NAME.test(photoName)) throw new Error('unexpected photo name');
    this.photosCap.consume();
    return this.mediaUrl(photoName, PHOTO_MAX_WIDTH_PX);
  }

  async getThumbnail(placeId: string): Promise<PlaceThumbnail | null> {
    // One count for the pair (the photos-only details call and the small image).
    this.thumbnailsCap.consume();
    const data = await this.google.request<Pick<GoogleDetails, 'photos'>>({
      label: 'places:thumbnail',
      url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
      method: 'GET',
      keyIn: 'header',
      fieldMask: THUMBNAIL_FIELD_MASK,
    });
    // The photo name is used right away and never kept (Google: names are not cached).
    const photo = (data.photos ?? []).find(
      (p) => typeof p.name === 'string' && PHOTO_NAME.test(p.name),
    );
    if (!photo) return null;
    const url = await this.mediaUrl(photo.name as string, THUMBNAIL_MAX_WIDTH_PX);
    return { url, attributions: toAttributions(photo.authorAttributions) };
  }

  private async mediaUrl(photoName: string, maxWidthPx: number): Promise<string> {
    // skipHttpRedirect: Google answers JSON with a temporary photoUri (no image bytes
    // through our server, and the key stays in the request header).
    const data = await this.google.request<{ photoUri?: unknown }>({
      label: 'places:photo',
      url: `https://places.googleapis.com/v1/${photoName}/media`,
      method: 'GET',
      keyIn: 'header',
      query: { maxWidthPx: String(maxWidthPx), skipHttpRedirect: 'true' },
    });
    const url = httpsUrl(data.photoUri);
    if (!url || !PHOTO_URL_HOST.test(new URL(url).hostname)) {
      throw new Error('unexpected photo address');
    }
    return url;
  }
}

function httpsUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

function toAttributions(
  list: { displayName?: unknown; uri?: unknown }[] | undefined,
): PhotoAttribution[] {
  return (list ?? []).flatMap((a) => {
    if (typeof a.displayName !== 'string' || !a.displayName.trim()) return [];
    const uri = httpsUrl(a.uri);
    return [{ displayName: a.displayName.trim(), ...(uri ? { uri } : {}) }];
  });
}

function toPoint(point: Partial<HoursPoint> | undefined): HoursPoint | null {
  if (!point) return null;
  const { day, hour = 0, minute = 0 } = point;
  if (!Number.isInteger(day) || (day as number) < 0 || (day as number) > 6) return null;
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return { day: day as number, hour, minute };
}

/** Google's answer, kept only where the value has the expected type and shape. */
export function toRecord(data: GoogleDetails): PlaceDetailsRecord | null {
  const details: PlaceDetails = {};
  const summary = data.editorialSummary?.text;
  if (typeof summary === 'string' && summary.trim()) details.summary = summary.trim();

  const hours = data.regularOpeningHours;
  if (Array.isArray(hours?.weekdayDescriptions)) {
    const lines = hours.weekdayDescriptions.filter((l): l is string => typeof l === 'string');
    if (lines.length > 0) details.weekdayDescriptions = lines;
  }
  const periods = (hours?.periods ?? []).flatMap((period) => {
    const open = toPoint(period.open);
    if (!open) return [];
    const close = toPoint(period.close);
    return [close ? { open, close } : { open }];
  });
  if (periods.length > 0) details.periods = periods;
  if (Number.isInteger(data.utcOffsetMinutes))
    details.utcOffsetMinutes = data.utcOffsetMinutes as number;

  const website =
    httpsUrl(data.websiteUri) ??
    (typeof data.websiteUri === 'string' && /^http:\/\//.test(data.websiteUri)
      ? data.websiteUri
      : undefined);
  if (website) details.websiteUri = website;
  if (
    typeof data.internationalPhoneNumber === 'string' &&
    /^\+?[\d\s()-]{5,30}$/.test(data.internationalPhoneNumber)
  ) {
    details.phone = data.internationalPhoneNumber;
  }
  if (typeof data.rating === 'number' && data.rating >= 1 && data.rating <= 5)
    details.rating = data.rating;
  if (Number.isInteger(data.userRatingCount) && (data.userRatingCount as number) >= 0) {
    details.ratingCount = data.userRatingCount as number;
  }
  const maps = httpsUrl(data.googleMapsUri);
  if (maps) details.googleMapsUri = maps;

  const photoNames: string[] = [];
  const photos: PlacePhoto[] = [];
  for (const photo of data.photos ?? []) {
    if (photos.length >= MAX_PHOTOS) break;
    if (typeof photo.name !== 'string' || !PHOTO_NAME.test(photo.name)) continue;
    photoNames.push(photo.name);
    photos.push({
      index: photos.length,
      widthPx: Number.isInteger(photo.widthPx) ? (photo.widthPx as number) : 0,
      heightPx: Number.isInteger(photo.heightPx) ? (photo.heightPx as number) : 0,
      attributions: toAttributions(photo.authorAttributions),
    });
  }
  if (photos.length > 0) details.photos = photos;

  return Object.keys(details).length > 0 ? { details, photoNames } : null;
}

type Cached<T> = { expiresAt: number; value: T };

function remember<T>(cache: Map<string, Cached<T>>, key: string, value: T, ttl: number): void {
  const now = Date.now();
  for (const [k, entry] of cache) if (entry.expiresAt <= now) cache.delete(k);
  while (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, { expiresAt: now + ttl, value });
}

function fresh<T>(cache: Map<string, Cached<T>>, key: string): Cached<T> | undefined {
  const entry = cache.get(key);
  return entry && entry.expiresAt > Date.now() ? entry : undefined;
}

/** OFF: TIMELINE_PLACE_PHOTOS is not on (the page stops asking). NONE: no photo. */
export type ThumbnailResult =
  | ({ available: true; source: 'google' } & PlaceThumbnail)
  | { available: false; reason: 'OFF' | 'NONE' | 'DAILY_LIMIT' | 'NOT_AVAILABLE' };

export type PhotoUrlResult =
  { ok: true; url: string } | { ok: false; reason: 'NOT_FOUND' | 'DAILY_LIMIT' | 'NOT_AVAILABLE' };

/** The one entry point: short memory caches and a calm answer for every outcome. */
@Injectable()
export class PlaceDetailsService {
  private readonly logger = new Logger(PlaceDetailsService.name);
  private readonly details = new Map<string, Cached<PlaceDetailsRecord | null>>();
  private readonly photoUrls = new Map<string, Cached<string>>();
  private readonly thumbnails = new Map<string, Cached<PlaceThumbnail | null>>();
  /** TIMELINE_PLACE_PHOTOS=on (off without a config, as in unit tests). */
  readonly thumbnailsOn: boolean;

  constructor(
    private readonly source: PlaceDetailsSource,
    @Optional() config?: ConfigService,
  ) {
    this.thumbnailsOn = config ? readPlacesConfig(config).timelinePlacePhotos : false;
  }

  /**
   * A timeline thumbnail. Off unless TIMELINE_PLACE_PHOTOS=on (then no lookup at all).
   * The temporary address, or "no photo", is kept in memory for a few minutes only;
   * photo names are never kept. Limits and failures are not cached.
   */
  async getThumbnail(placeId: string): Promise<ThumbnailResult> {
    if (!this.thumbnailsOn) return { available: false, reason: 'OFF' };
    const cached = fresh(this.thumbnails, placeId);
    if (cached) return thumbnailResult(cached.value);
    try {
      const thumbnail = await this.source.getThumbnail(placeId);
      remember(this.thumbnails, placeId, thumbnail, PHOTO_URL_CACHE_TTL_MS);
      return thumbnailResult(thumbnail);
    } catch (err) {
      if (err instanceof DetailsLimitReachedError || err instanceof ServiceUnavailableException) {
        return { available: false, reason: 'DAILY_LIMIT' };
      }
      this.logger.warn(`place thumbnail lookup failed (${(err as Error)?.name ?? 'Error'})`);
      return { available: false, reason: 'NOT_AVAILABLE' };
    }
  }

  async getDetails(
    placeId: string,
    languageCode = DETAILS_LANGUAGE,
  ): Promise<PlaceDetailsResponse> {
    const key = `${placeId}|${languageCode}`;
    const cached = fresh(this.details, key);
    if (cached) return toResponse(cached.value);

    let record: PlaceDetailsRecord | null;
    try {
      record = await this.source.getDetails(placeId, languageCode);
    } catch (err) {
      // Limits and failures are not cached, and never a 5xx: a later click may work.
      if (err instanceof DetailsLimitReachedError || err instanceof ServiceUnavailableException) {
        return { available: false, reason: 'DAILY_LIMIT', message: NO_DETAILS_MESSAGE };
      }
      this.logger.warn(`place details lookup failed (${(err as Error)?.name ?? 'Error'})`);
      return { available: false, reason: 'NOT_AVAILABLE', message: NO_DETAILS_MESSAGE };
    }
    remember(this.details, key, record, DETAILS_CACHE_TTL_MS);
    return toResponse(record);
  }

  /**
   * The regular opening hours of a place whose details are already in the memory cache
   * (someone opened it lately), else undefined. Never calls Google.
   */
  cachedPeriods(placeId: string, languageCode = DETAILS_LANGUAGE): HoursPeriod[] | undefined {
    const periods = fresh(this.details, `${placeId}|${languageCode}`)?.value?.details.periods;
    return periods?.length ? periods : undefined;
  }

  /**
   * A temporary address for photo `index` of a place whose details are in the memory
   * cache (else NOT_FOUND, no Google call).
   */
  async getPhotoUrl(
    placeId: string,
    index: number,
    languageCode = DETAILS_LANGUAGE,
  ): Promise<PhotoUrlResult> {
    const record = fresh(this.details, `${placeId}|${languageCode}`)?.value;
    const name = record?.photoNames[index];
    if (!name) return { ok: false, reason: 'NOT_FOUND' };

    const key = `${placeId}|${index}`;
    const cached = fresh(this.photoUrls, key);
    if (cached) return { ok: true, url: cached.value };
    try {
      const url = await this.source.getPhotoUrl(name);
      remember(this.photoUrls, key, url, PHOTO_URL_CACHE_TTL_MS);
      return { ok: true, url };
    } catch (err) {
      if (err instanceof DetailsLimitReachedError || err instanceof ServiceUnavailableException) {
        return { ok: false, reason: 'DAILY_LIMIT' };
      }
      this.logger.warn(`place photo lookup failed (${(err as Error)?.name ?? 'Error'})`);
      return { ok: false, reason: 'NOT_AVAILABLE' };
    }
  }
}

function thumbnailResult(thumbnail: PlaceThumbnail | null): ThumbnailResult {
  return thumbnail
    ? { available: true, source: 'google', ...thumbnail }
    : { available: false, reason: 'NONE' };
}

function toResponse(record: PlaceDetailsRecord | null): PlaceDetailsResponse {
  return record
    ? { available: true, ...record.details }
    : { available: false, reason: 'NOT_AVAILABLE', message: NO_DETAILS_MESSAGE };
}
