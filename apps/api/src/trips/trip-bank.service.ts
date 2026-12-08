import { BadRequestException, Injectable } from '@nestjs/common';
import { CustomPlacesService } from '../custom-places/custom-places.service';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import type { LatLng } from '../places/geo';
import {
  PersonalizedPlacesService,
  type TripPlacesResponse,
} from '../search-plan/personalized-places.service';
import { LocationService } from './location.service';
import type { TripDocument } from './trip.schema';

export type BankRequest = {
  radiusMeters: number;
  limit: number;
  cuisines?: boolean;
  /** Never ask the LLM for a search plan (use a stored one only). */
  storedPlanOnly?: boolean;
};

/**
 * The attractions bank for a trip: the cached Google searches near the hotel, the search
 * plan's places, and the user's own places. Shared by GET /trips/:id/places and the
 * schedule builder, so both see the same places under the same caches and daily caps.
 */
@Injectable()
export class TripBankService {
  constructor(
    private readonly locations: LocationService,
    private readonly personalizedPlaces: PersonalizedPlacesService,
    private readonly customPlaces: CustomPlacesService,
    private readonly tripPlaces: TripPlacesMemory,
  ) {}

  /** 400 when the trip has no coordinates; Google errors (e.g. 503 daily cap) pass through. */
  async load(
    trip: TripDocument,
    request: BankRequest,
  ): Promise<TripPlacesResponse & { origin: LatLng }> {
    const location = await this.locations.getOrResolve(trip);
    if (!location) {
      throw new BadRequestException('Trip has no coordinates yet');
    }
    const origin = { lat: location.lat, lng: location.lng };
    const found = await this.personalizedPlaces.findPlaces(trip, {
      ...origin,
      radiusMeters: request.radiusMeters,
      limit: request.limit,
      cuisines: request.cuisines,
      storedPlanOnly: request.storedPlanOnly,
    });
    // The places the user added from the search box (not with the cuisine searches).
    const result = request.cuisines
      ? found
      : await this.customPlaces.mergeIntoBank(trip, location, found);
    // Remembered for descriptions, details and the schedule (memory only).
    this.tripPlaces.remember(String(trip._id), result.places);
    return { ...result, origin };
  }
}
