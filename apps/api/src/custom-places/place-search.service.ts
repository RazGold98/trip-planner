import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import { haversineMeters } from '../places/geo';
import {
  categoryFor,
  categoryForPrimaryType,
  type RestaurantSubcategory,
  restaurantSubcategoryFor,
} from '../places/google-type-map';
import { DetailsLimitReachedError } from '../places/place-details.service';
import {
  PLACE_SEARCH_RADIUS_METERS,
  type PlaceSearchHit,
  PlaceSearchSource,
} from '../places/place-search.source';
import { verifyPlace, type VerificationReason } from '../places/place-verification';
import type { Place } from '../places/place.types';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';

/** Results shown per search. */
export const MAX_SEARCH_RESULTS = 5;
/** A search answer, and which ids it returned to whom, is kept this long (memory only). */
export const PLACE_SEARCH_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;
const RETURNED_MAX_ENTRIES = 1000;
export const PLACE_SEARCH_LIMIT_MESSAGE = 'Place search limit reached for today';

export type SearchStatus = Exclude<VerificationReason, 'MISSING_DATA'> | 'OPERATIONAL';

/** One row of the search box. Only `addable` rows can be added. */
export type PlaceSearchResultItem = {
  placeId: string;
  name: string;
  /** The bank category; missing when the place fits none (then it cannot be added). */
  category?: TripInterest;
  subcategory?: RestaurantSubcategory;
  distanceMeters: number;
  rating?: number;
  address?: string;
  /** Google's business status, mapped: OPERATIONAL or why not. */
  status: SearchStatus;
  operational: boolean;
  addable: boolean;
  /** Why it cannot be added. */
  reason?: 'NOT_OPERATIONAL' | 'NO_CATEGORY';
  /** Already shown in the trip's bank (found by its searches, or added before). */
  inBank: boolean;
};

/**
 * GET /trips/:id/places/search: non-operational results are RETURNED (shown disabled
 * with their status); results without id, name or location are dropped and counted in
 * `hidden`, like the bank's verification rule.
 */
export type PlaceSearchResponse = { results: PlaceSearchResultItem[]; hidden: number };

/** What a search returned to one user for one trip: the add endpoint trusts only this. */
export type ReturnedPlace = { place: Place | null; status: SearchStatus };

type Cached<T> = { expiresAt: number; value: T };

/** Lower case, single spaces: "  Da  Mario " and "da mario" share one Google request. */
export function normalizeQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ').toLowerCase();
}

@Injectable()
export class PlaceSearchService {
  private readonly logger = new Logger(PlaceSearchService.name);
  private readonly cache = new Map<string, Cached<PlaceSearchHit[]>>();
  private readonly returned = new Map<string, Cached<Map<string, ReturnedPlace>>>();
  /** Tests set the clock. */
  now: () => number = () => Date.now();

  constructor(
    private readonly source: PlaceSearchSource,
    private readonly tripPlaces: TripPlacesMemory,
  ) {}

  async search(
    userId: string,
    trip: { id: string; interests: readonly TripInterest[]; customPlaceIds: readonly string[] },
    origin: { lat: number; lng: number },
    query: string,
  ): Promise<PlaceSearchResponse> {
    const hits = await this.hits(query, origin);
    const results: PlaceSearchResultItem[] = [];
    const returned = new Map<string, ReturnedPlace>();
    let hidden = 0;
    for (const hit of hits) {
      if (results.length >= MAX_SEARCH_RESULTS) break;
      const check = verifyPlace(hit);
      if (!check.verified && check.reason === 'MISSING_DATA') {
        hidden += 1;
        continue;
      }
      const position = { lat: hit.lat as number, lng: hit.lng as number };
      const distanceMeters = Math.round(haversineMeters(origin, position));
      if (distanceMeters > PLACE_SEARCH_RADIUS_METERS) continue;
      const id = hit.id as string;
      // MISSING_DATA was dropped above.
      const status = (check.verified ? 'OPERATIONAL' : check.reason) as SearchStatus;
      const category = categoryOf(hit, trip.interests);
      const subcategory =
        category === 'restaurants'
          ? ((hit.subcategory as RestaurantSubcategory | undefined) ??
            restaurantSubcategoryFor(hit.primaryType))
          : undefined;
      const rating =
        typeof hit.rating === 'number' && hit.rating >= 1 && hit.rating <= 5
          ? hit.rating
          : undefined;
      const operational = check.verified;
      const item: PlaceSearchResultItem = {
        placeId: id,
        name: hit.name as string,
        ...(category ? { category } : {}),
        ...(subcategory ? { subcategory } : {}),
        distanceMeters,
        ...(rating !== undefined ? { rating } : {}),
        ...(hit.address ? { address: hit.address } : {}),
        status,
        operational,
        addable: operational && !!category,
        ...(!operational
          ? { reason: 'NOT_OPERATIONAL' as const }
          : !category
            ? { reason: 'NO_CATEGORY' as const }
            : {}),
        inBank: trip.customPlaceIds.includes(id) || this.tripPlaces.find(trip.id, [id]).length > 0,
      };
      results.push(item);
      returned.set(id, {
        status,
        place:
          operational && category
            ? {
                id,
                name: item.name,
                category,
                ...(subcategory ? { subcategory } : {}),
                ...position,
                ...(item.address ? { address: item.address } : {}),
                distanceMeters,
                ...(rating !== undefined ? { rating } : {}),
                ...(typeof hit.userRatingCount === 'number' && rating !== undefined
                  ? { userRatingCount: hit.userRatingCount }
                  : {}),
                source: hit.source,
                verified: hit.source === 'google',
              }
            : null,
      });
    }
    this.rememberReturned(userId, trip.id, returned);
    return { results, hidden };
  }

  /** A place a search returned to this user for this trip in the last 10 minutes. */
  returnedPlace(userId: string, tripId: string, placeId: string): ReturnedPlace | undefined {
    const entry = this.returned.get(`${userId}|${tripId}`);
    if (!entry || entry.expiresAt <= this.now()) return undefined;
    return entry.value.get(placeId);
  }

  /** The Google answer for this query near this hotel (10 minutes in memory). */
  private async hits(
    query: string,
    origin: { lat: number; lng: number },
  ): Promise<PlaceSearchHit[]> {
    const key = `${normalizeQuery(query)}|${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value;
    let hits: PlaceSearchHit[];
    try {
      hits = await this.source.search(query.trim().replace(/\s+/g, ' '), origin);
    } catch (err) {
      // The search box's own cap: the same 503 "daily limit" answer as the shared cap.
      if (err instanceof DetailsLimitReachedError) {
        throw new ServiceUnavailableException(PLACE_SEARCH_LIMIT_MESSAGE);
      }
      this.logger.warn(`place search failed (${(err as Error)?.name ?? 'Error'})`);
      throw err;
    }
    remember(this.cache, key, hits, this.now(), CACHE_MAX_ENTRIES);
    return hits;
  }

  /** Adds to what this user saw for this trip (a later search keeps the earlier ids). */
  private rememberReturned(userId: string, tripId: string, places: Map<string, ReturnedPlace>) {
    const key = `${userId}|${tripId}`;
    const previous = this.returned.get(key);
    const merged =
      previous && previous.expiresAt > this.now()
        ? new Map([...previous.value, ...places])
        : places;
    remember(this.returned, key, merged, this.now(), RETURNED_MAX_ENTRIES);
  }
}

/** The trip's interests first, then any interest; fake places know theirs. */
function categoryOf(
  hit: PlaceSearchHit,
  interests: readonly TripInterest[],
): TripInterest | undefined {
  if (hit.category) return hit.category as TripInterest;
  const pick = (wanted: readonly TripInterest[]) =>
    hit.primaryType
      ? (categoryForPrimaryType(hit.primaryType, wanted) ?? categoryFor(hit.types ?? [], wanted))
      : categoryFor(hit.types ?? [], wanted);
  return (interests.length > 0 ? pick(interests) : undefined) ?? pick(TRIP_INTERESTS);
}

function remember<T>(
  cache: Map<string, Cached<T>>,
  key: string,
  value: T,
  now: number,
  max: number,
): void {
  for (const [k, entry] of cache) if (entry.expiresAt <= now) cache.delete(k);
  cache.delete(key);
  while (cache.size >= max) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, { expiresAt: now + PLACE_SEARCH_TTL_MS, value });
}
