import { Injectable, Logger } from '@nestjs/common';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import { haversineMeters } from '../places/geo';
import {
  categoryFor,
  categoryForPrimaryType,
  type RestaurantSubcategory,
  restaurantSubcategoryFor,
} from '../places/google-type-map';
import { type LookedUpPlace, PlaceLookupSource } from '../places/place-lookup.source';
import { verifyPlace } from '../places/place-verification';
import type { Place } from '../places/place.types';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';

/** A looked-up place is reused for 10 minutes (memory only, like the search cache). */
export const LOOKUP_CACHE_TTL_MS = 10 * 60 * 1000;
const LOOKUP_CACHE_MAX = 500;

export type ResolveResult =
  { placeId: string; place: Place } | { placeId: string; unavailable: true };

/**
 * Restores schedule items the server no longer has in memory (after a restart, or
 * when the bank shows other places): one minimal Place Details lookup per place,
 * the same verification rule as the bank, the same card shape. Never throws.
 */
@Injectable()
export class ScheduleResolveService {
  private readonly logger = new Logger(ScheduleResolveService.name);
  private readonly cache = new Map<string, { expiresAt: number; value: LookedUpPlace | null }>();

  constructor(
    private readonly source: PlaceLookupSource,
    private readonly tripPlaces: TripPlacesMemory,
  ) {}

  async resolve(
    tripId: string,
    origin: { lat: number; lng: number } | null,
    interests: readonly TripInterest[],
    placeIds: readonly string[],
  ): Promise<ResolveResult[]> {
    const results: ResolveResult[] = [];
    for (const placeId of [...new Set(placeIds)]) {
      const [known] = this.tripPlaces.find(tripId, [placeId]);
      if (known) {
        results.push({ placeId, place: known });
        continue;
      }
      const place = origin ? await this.lookupPlace(placeId, origin, interests) : null;
      if (place) {
        this.tripPlaces.remember(tripId, [place]);
        results.push({ placeId, place });
      } else {
        results.push({ placeId, unavailable: true });
      }
    }
    return results;
  }

  private async lookupPlace(
    placeId: string,
    origin: { lat: number; lng: number },
    interests: readonly TripInterest[],
  ): Promise<Place | null> {
    let found: LookedUpPlace | null;
    const cached = this.cache.get(placeId);
    if (cached && cached.expiresAt > Date.now()) {
      found = cached.value;
    } else {
      try {
        found = await this.source.lookup(placeId);
      } catch (err) {
        // Cap reached, quota, Google down: unavailable this time (not cached).
        this.logger.warn(`schedule place lookup failed (${(err as Error)?.name ?? 'Error'})`);
        return null;
      }
      this.remember(placeId, found);
    }
    return found ? toPlace(found, origin, interests) : null;
  }

  private remember(placeId: string, value: LookedUpPlace | null): void {
    const now = Date.now();
    for (const [k, entry] of this.cache) if (entry.expiresAt <= now) this.cache.delete(k);
    while (this.cache.size >= LOOKUP_CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.cache.set(placeId, { expiresAt: now + LOOKUP_CACHE_TTL_MS, value });
  }
}

/** The bank card shape, or null when the place fails verification or fits no category. */
export function toPlace(
  found: LookedUpPlace,
  origin: { lat: number; lng: number },
  interests: readonly TripInterest[],
): Place | null {
  const check = verifyPlace({
    id: found.id,
    name: found.name,
    lat: found.lat,
    lng: found.lng,
    businessStatus: found.businessStatus,
  });
  if (!check.verified) return null;

  // The trip's interests first (its chips), then any interest (it was in the bank once).
  const pick = (wanted: readonly TripInterest[]) =>
    found.primaryType
      ? (categoryForPrimaryType(found.primaryType, wanted) ??
        categoryFor(found.types ?? [], wanted))
      : categoryFor(found.types ?? [], wanted);
  const category =
    found.category ??
    pick(interests.length > 0 ? interests : TRIP_INTERESTS) ??
    pick(TRIP_INTERESTS);
  if (!category) return null;

  const position = { lat: found.lat as number, lng: found.lng as number };
  const place: Place = {
    id: found.id,
    name: found.name as string,
    category,
    ...position,
    distanceMeters: Math.round(haversineMeters(origin, position)),
    source: found.source,
    verified: found.source === 'google',
  };
  if (category === 'restaurants') {
    const subcategory =
      (found.subcategory as RestaurantSubcategory | undefined) ??
      restaurantSubcategoryFor(found.primaryType);
    if (subcategory) place.subcategory = subcategory;
  }
  return place;
}
