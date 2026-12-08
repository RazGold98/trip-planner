import { Injectable, Logger } from '@nestjs/common';
import { type FilteredOutSummary, summarizeFiltered } from '../places/place-verification';
import type { Place, PlaceSearchResult } from '../places/place.types';
import { PlacesProvider } from '../places/places.provider';
import { type SearchPlanTrip, SearchPlanService } from './search-plan.service';

/** GET /trips/:id/places: verified places, and how many were hidden (numbers only). */
export type TripPlacesResponse = { places: Place[]; filteredOut: FilteredOutSummary };

export type PlacesRequest = {
  lat: number;
  lng: number;
  radiusMeters: number;
  limit: number;
  cuisines?: boolean;
  /** Use only a plan already stored (never ask the LLM for one). Default false. */
  storedPlanOnly?: boolean;
};

/**
 * The trip's places: the standard Nearby Search, plus (on page open) the places found
 * by the trip's search plan, merged by place id and marked `personalized`.
 * If anything in the plan path fails, the standard result is returned unchanged.
 */
@Injectable()
export class PersonalizedPlacesService {
  private readonly logger = new Logger(PersonalizedPlacesService.name);

  constructor(
    private readonly places: PlacesProvider,
    private readonly searchPlans: SearchPlanService,
  ) {}

  async findPlaces(trip: SearchPlanTrip, request: PlacesRequest): Promise<TripPlacesResponse> {
    const nearbyPromise = this.places.searchNearbyReport({
      lat: request.lat,
      lng: request.lng,
      radiusMeters: request.radiusMeters,
      interests: [...trip.interests],
      limit: request.limit,
      cuisines: request.cuisines,
    });
    // The cuisine searches (restaurants chip) stay as before (no plan), filtered too.
    if (request.cuisines) return toResponse(await nearbyPromise);

    // Plan and Nearby Search in parallel; the plan never fails the request.
    const plannedPromise = this.planned(trip, request);
    const nearby = await nearbyPromise;
    const planned = await plannedPromise;
    if (!planned) return toResponse(nearby);

    const plannedIds = new Set(planned.places.map((place) => place.id));
    const byId = new Map<string, Place>();
    for (const place of nearby.places) {
      byId.set(place.id, { ...place, personalized: plannedIds.has(place.id) });
    }
    for (const place of planned.places) {
      if (!byId.has(place.id)) byId.set(place.id, { ...place, personalized: true });
    }
    return {
      places: [...byId.values()]
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, request.limit),
      // A hidden place found by both searches counts once.
      filteredOut: summarizeFiltered([...nearby.filtered, ...planned.filtered]),
    };
  }

  /** Places from the plan's queries, or null (no plan, or any failure). */
  private async planned(
    trip: SearchPlanTrip,
    request: PlacesRequest,
  ): Promise<PlaceSearchResult | null> {
    try {
      const queries = request.storedPlanOnly
        ? await this.searchPlans.getStoredPlan(trip)
        : await this.searchPlans.getPlan(trip);
      if (!queries) return null;
      return await this.places.searchTextReport({
        lat: request.lat,
        lng: request.lng,
        radiusMeters: request.radiusMeters,
        queries,
        interests: [...trip.interests],
      });
    } catch (err) {
      const status = (err as { getStatus?: () => number }).getStatus?.();
      this.logger.warn(
        `personalized search failed (${(err as Error)?.name ?? 'Error'}${status ? ` ${status}` : ''}); using the standard search`,
      );
      return null;
    }
  }
}

function toResponse(result: PlaceSearchResult): TripPlacesResponse {
  return { places: result.places, filteredOut: summarizeFiltered(result.filtered) };
}
