import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';
import { haversineMeters } from './geo';
import { GoogleApiClient } from './google-api.client';
import { dedupePlaces } from './dedupe';
import {
  categoryFor,
  categoryForPrimaryType,
  cuisinePlanFor,
  restaurantSubcategoryFor,
  searchPlanFor,
} from './google-type-map';
import type { Place, PlanQuery, SearchNearbyParams, SearchTextParams } from './place.types';
import { readPlacesConfig } from './places.config';
import { PlacesProvider } from './places.provider';

export const SEARCH_NEARBY_URL = 'https://places.googleapis.com/v1/places:searchNearby';
export const SEARCH_TEXT_URL = 'https://places.googleapis.com/v1/places:searchText';

/**
 * Text Search (search plan) is biased to a fixed circle around the hotel, the largest
 * radius the trip page offers, and results are then filtered by the chosen radius. So
 * the cached answer does not depend on the radius, and changing it costs no request.
 */
export const PLAN_SEARCH_BIAS_METERS = 20_000;

/** Google's hard limit for one Nearby Search (New) request. */
export const GOOGLE_MAX_RESULTS = 20;

/** Requests to Google running at the same time for one search. */
export const SEARCH_CONCURRENCY = 4;

/** Most places one search returns, after merging all requests. */
export const MAX_TOTAL_RESULTS = 200;

/**
 * Same search again within this time is answered from memory (no Google request).
 * In memory only, never written to the database; entries expire on their own.
 */
export const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
export const SEARCH_CACHE_MAX_ENTRIES = 200;

export const DEFAULT_LANGUAGE_CODE = 'en';

/**
 * Basic fields only. All of these, including primaryType, are in the
 * "Nearby Search Pro" SKU (checked 2026-11-29 on Google's Nearby Search
 * field mask docs). A request bills at the highest SKU among its fields.
 */
export const BASIC_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.formattedAddress',
  'places.types',
  'places.primaryType',
].join(',');

/**
 * Rating and rating count, only when GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true
 * (default false). Either field moves every request to the "Nearby Search Enterprise"
 * SKU (checked 2026-12-03: $35 per 1000 after 1,000 free a month, vs Pro at $32 after
 * 5,000 free). No opening hours, reviews, photos or editorial summary: those cost the
 * same or more and are not shown.
 */
export const DETAILS_FIELDS = ['places.rating', 'places.userRatingCount'];

type GooglePlace = {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  formattedAddress?: string;
  types?: string[];
  /** Google's main type for the place, e.g. 'cafe' or 'hotel'. Can be missing. */
  primaryType?: string;
  rating?: number;
  userRatingCount?: number;
};

type SearchNearbyResponse = { places?: GooglePlace[] };

export type DropReason =
  | 'missing fields'
  | 'primaryType not in interests'
  | 'no matching type'
  | 'outside radius'
  | 'duplicate'
  | 'over limit';

/** A Google result that searchNearby did not return. Debug only. */
export type DroppedPlace = { name: string; primaryType?: string; reason: DropReason };

/**
 * Places from Google Places API (New), Nearby Search.
 *
 * One request returns at most 20 places, ranked by popularity, so a single request
 * for all interests leaves most categories empty. This provider runs one request per
 * interest on page open, and the cuisine requests only on demand (`cuisines: true`),
 * merges and dedupes the results, and keeps them in a short in-memory cache.
 *
 * STORAGE RULE: results are returned to the client only. Nothing here is saved in
 * MongoDB. The cache lives in process memory for SEARCH_CACHE_TTL_MS.
 */
@Injectable()
export class GooglePlacesProvider extends PlacesProvider {
  private readonly logger = new Logger(GooglePlacesProvider.name);
  private readonly includeDetails: boolean;
  private readonly cache = new Map<string, { expiresAt: number; places: Place[] }>();

  /**
   * DEBUG ONLY (used by scripts/places-experiment.ts). Called after each
   * search with the Google results that were filtered out of those same
   * responses, so it never costs an extra request. Not part of PlacesProvider
   * and not set by the app. Printed to the console only, never stored.
   */
  onDropped?: (dropped: DroppedPlace[]) => void;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    this.includeDetails = readPlacesConfig(config).googleIncludeRatingAndHours;
  }

  async searchNearby({
    lat,
    lng,
    radiusMeters,
    interests,
    limit,
    languageCode = DEFAULT_LANGUAGE_CODE,
    cuisines = false,
  }: SearchNearbyParams): Promise<Place[]> {
    const origin = { lat, lng };
    const max = Math.min(Math.max(limit, 1), MAX_TOTAL_RESULTS);

    const key = cacheKey(
      origin,
      radiusMeters,
      interests,
      languageCode,
      this.includeDetails,
      cuisines,
    );
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      this.onDropped?.([]);
      return withDistances(cached.places, origin, radiusMeters).slice(0, max);
    }

    // Empty interests = a default mix of searches, and any of our interests may match.
    const wanted: readonly TripInterest[] = interests.length > 0 ? interests : TRIP_INTERESTS;
    const plan = cuisines ? cuisinePlanFor(interests) : searchPlanFor(interests);
    if (plan.length === 0) {
      // Nothing to search for (no Google type, or cuisines without restaurants): no request.
      this.onDropped?.([]);
      return [];
    }

    const results = await runWithConcurrency(plan, SEARCH_CONCURRENCY, (includedTypes) =>
      this.requestNearby(origin, radiusMeters, includedTypes, languageCode),
    );
    const responses = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const failures = results.length - responses.length;
    if (responses.length === 0) {
      // Every request failed: pass on the first error (502, or 503 for the daily cap).
      throw (results[0] as PromiseRejectedResult).reason;
    }
    if (failures > 0) {
      this.logger.warn(`places:searchNearby: ${failures} of ${results.length} requests failed`);
    }

    const dropped = new Map<string, DroppedPlace>();
    const drop = (gp: GooglePlace, reason: DropReason) => {
      const entry = {
        name: gp.displayName?.text ?? '(no name)',
        primaryType: gp.primaryType,
        reason,
      };
      // The same place can come back from several requests: report it once.
      dropped.set(`${gp.id ?? entry.name}|${reason}`, entry);
    };

    // Merge: the same place id from several requests counts once.
    const byId = new Map<string, { place: Place; gp: GooglePlace }>();
    for (const gp of responses.flatMap((data) => data.places ?? [])) {
      if (gp.id && byId.has(gp.id)) continue;
      const result = this.toPlace(gp, origin, wanted);
      if (typeof result === 'string') drop(gp, result);
      else if (result.distanceMeters > radiusMeters) drop(gp, 'outside radius');
      else byId.set(result.id, { place: result, gp });
    }
    const candidates = [...byId.values()].sort(
      (a, b) => a.place.distanceMeters - b.place.distanceMeters,
    );

    // After sorting, so the nearest copy of a same-name duplicate is the one kept.
    const unique = new Set(dedupePlaces(candidates.map((c) => c.place)));
    const merged: Place[] = [];
    for (const { place, gp } of candidates) {
      if (!unique.has(place)) drop(gp, 'duplicate');
      else if (merged.length >= MAX_TOTAL_RESULTS) drop(gp, 'over limit');
      else merged.push(place);
    }

    // Only a complete answer is cached, so a failed request is retried next time.
    if (failures === 0) this.remember(key, merged);

    for (const place of merged.slice(max)) {
      const entry = byId.get(place.id);
      if (entry) drop(entry.gp, 'over limit');
    }
    this.onDropped?.([...dropped.values()]);
    return merged.slice(0, max);
  }

  /**
   * The trip's search-plan queries: one Text Search request per query, biased around
   * the hotel, same field mask (and rating flag) as Nearby Search, same quota and
   * 10-minute memory cache. The category comes from the place's Google type,
   * preferring the query's own interest; a place matching none of the trip's
   * interests is dropped, exactly like Nearby Search.
   */
  async searchText({
    lat,
    lng,
    radiusMeters,
    queries,
    interests,
    languageCode = DEFAULT_LANGUAGE_CODE,
  }: SearchTextParams): Promise<Place[]> {
    const origin = { lat, lng };
    if (queries.length === 0) return [];

    const key = textCacheKey(origin, queries, interests, languageCode, this.includeDetails);
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return withDistances(cached.places, origin, radiusMeters);
    }

    const results = await runWithConcurrency(queries, SEARCH_CONCURRENCY, (q) =>
      this.requestText(origin, q, languageCode),
    );
    const fulfilled = results.flatMap((r, i) =>
      r.status === 'fulfilled' ? [{ query: queries[i], data: r.value }] : [],
    );
    const failures = results.length - fulfilled.length;
    if (fulfilled.length === 0) {
      throw (results[0] as PromiseRejectedResult).reason;
    }
    if (failures > 0) {
      this.logger.warn(`places:searchText: ${failures} of ${results.length} requests failed`);
    }

    const wanted: readonly TripInterest[] = interests.length > 0 ? interests : TRIP_INTERESTS;
    const byId = new Map<string, Place>();
    for (const { query, data } of fulfilled) {
      // The query's interest first, so a match there decides the chip.
      const preferred = [query.interest, ...wanted.filter((i) => i !== query.interest)];
      for (const gp of data.places ?? []) {
        if (gp.id && byId.has(gp.id)) continue;
        const place = this.toPlace(gp, origin, preferred);
        if (typeof place !== 'string') byId.set(place.id, place);
      }
    }
    const merged = dedupePlaces(
      [...byId.values()].sort((a, b) => a.distanceMeters - b.distanceMeters),
    ).slice(0, MAX_TOTAL_RESULTS);

    if (failures === 0) this.remember(key, merged);
    return withDistances(merged, origin, radiusMeters);
  }

  private requestText(
    center: { lat: number; lng: number },
    query: PlanQuery,
    languageCode: string,
  ): Promise<SearchNearbyResponse> {
    return this.google.request<SearchNearbyResponse>({
      label: 'places:searchText',
      url: SEARCH_TEXT_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: this.includeDetails
        ? [BASIC_FIELD_MASK, ...DETAILS_FIELDS].join(',')
        : BASIC_FIELD_MASK,
      body: {
        textQuery: query.query,
        pageSize: GOOGLE_MAX_RESULTS,
        languageCode,
        locationBias: {
          circle: {
            center: { latitude: center.lat, longitude: center.lng },
            radius: PLAN_SEARCH_BIAS_METERS,
          },
        },
      },
    });
  }

  private requestNearby(
    center: { lat: number; lng: number },
    radiusMeters: number,
    includedTypes: string[],
    languageCode: string,
  ): Promise<SearchNearbyResponse> {
    return this.google.request<SearchNearbyResponse>({
      label: 'places:searchNearby',
      url: SEARCH_NEARBY_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: this.includeDetails
        ? [BASIC_FIELD_MASK, ...DETAILS_FIELDS].join(',')
        : BASIC_FIELD_MASK,
      body: {
        includedTypes,
        maxResultCount: GOOGLE_MAX_RESULTS,
        languageCode,
        locationRestriction: {
          circle: { center: { latitude: center.lat, longitude: center.lng }, radius: radiusMeters },
        },
      },
    });
  }

  private remember(key: string, places: Place[]): void {
    const now = Date.now();
    for (const [k, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(k);
    }
    // Map keeps insertion order: drop the oldest when full.
    while (this.cache.size >= SEARCH_CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { expiresAt: now + SEARCH_CACHE_TTL_MS, places });
  }

  private toPlace(
    gp: GooglePlace,
    origin: { lat: number; lng: number },
    wanted: readonly TripInterest[],
  ): Place | DropReason {
    const placeLat = gp.location?.latitude;
    const placeLng = gp.location?.longitude;
    const name = gp.displayName?.text;
    if (!gp.id || !name || typeof placeLat !== 'number' || typeof placeLng !== 'number') {
      return 'missing fields';
    }

    // primaryType decides the category. `types` is a loose list (a hotel can
    // list 'bar' and 'cafe'), so it is only used when primaryType is missing.
    // A primaryType that maps to none of the wanted interests drops the place.
    const category = gp.primaryType
      ? categoryForPrimaryType(gp.primaryType, wanted)
      : categoryFor(gp.types ?? [], wanted);
    if (!category) return gp.primaryType ? 'primaryType not in interests' : 'no matching type';

    const position = { lat: placeLat, lng: placeLng };
    const place: Place = {
      id: gp.id,
      name,
      category,
      ...position,
      distanceMeters: Math.round(haversineMeters(origin, position)),
      source: 'google',
      // Existence and location come from Google.
      verified: true,
    };
    if (category === 'restaurants') {
      const subcategory = restaurantSubcategoryFor(gp.primaryType);
      if (subcategory) place.subcategory = subcategory;
    }
    if (gp.formattedAddress) place.address = gp.formattedAddress;
    if (this.includeDetails) {
      if (typeof gp.rating === 'number' && gp.rating >= 1 && gp.rating <= 5) {
        place.rating = gp.rating;
      }
      if (Number.isInteger(gp.userRatingCount) && (gp.userRatingCount as number) >= 0) {
        place.userRatingCount = gp.userRatingCount;
      }
    }
    return place;
  }
}

/** Coordinates at ~11 m precision, so the same hotel always gets the same key. */
function cacheKey(
  origin: { lat: number; lng: number },
  radiusMeters: number,
  interests: readonly TripInterest[],
  languageCode: string,
  includeDetails: boolean,
  cuisines: boolean,
): string {
  return [
    cuisines ? 'cuisines' : 'page',
    origin.lat.toFixed(4),
    origin.lng.toFixed(4),
    radiusMeters,
    // Not sorted: the order of the interests decides each place's category.
    interests.join(','),
    languageCode,
    includeDetails ? 'details' : 'basic',
  ].join('|');
}

/** Search-plan cache key: no radius (results are filtered by radius after the cache). */
function textCacheKey(
  origin: { lat: number; lng: number },
  queries: readonly PlanQuery[],
  interests: readonly TripInterest[],
  languageCode: string,
  includeDetails: boolean,
): string {
  return [
    'text',
    origin.lat.toFixed(4),
    origin.lng.toFixed(4),
    queries.map((q) => `${q.interest}:${q.query.toLowerCase()}`).join('\u0001'),
    interests.join(','),
    languageCode,
    includeDetails ? 'details' : 'basic',
  ].join('|');
}

/** Cached places measured again from this origin (it may differ by a few meters). */
function withDistances(
  places: readonly Place[],
  origin: { lat: number; lng: number },
  radiusMeters: number,
): Place[] {
  return places
    .map((place) => ({ ...place, distanceMeters: Math.round(haversineMeters(origin, place)) }))
    .filter((place) => place.distanceMeters <= radiusMeters)
    .sort((a, b) => a.distanceMeters - b.distanceMeters);
}

/** Runs `task` for every item, at most `limit` at a time. Results keep the item order. */
async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { status: 'fulfilled', value: await task(items[index]) };
      } catch (reason) {
        results[index] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
