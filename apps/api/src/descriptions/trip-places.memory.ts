import { Injectable } from '@nestjs/common';
import type { Place } from '../places/place.types';

/** As long as the places search cache: Google data is kept in memory for 10 minutes. */
export const TRIP_PLACES_MEMORY_TTL_MS = 10 * 60 * 1000;
const MAX_TRIPS = 500;

/**
 * The places the server last sent for each trip (in process memory only, never in the
 * database). POST /trips/:id/places/descriptions looks places up here, so it never
 * trusts place data sent by the browser.
 */
@Injectable()
export class TripPlacesMemory {
  private readonly trips = new Map<string, { expiresAt: number; places: Map<string, Place> }>();

  /** Adds (or refreshes) places for a trip; each GET /places of the trip extends the time. */
  remember(tripId: string, places: readonly Place[]): void {
    const now = Date.now();
    for (const [id, entry] of this.trips) if (entry.expiresAt <= now) this.trips.delete(id);
    const entry = this.trips.get(tripId);
    const known = entry && entry.expiresAt > now ? entry.places : new Map<string, Place>();
    for (const place of places) known.set(place.id, place);
    this.trips.delete(tripId);
    while (this.trips.size >= MAX_TRIPS) {
      const oldest = this.trips.keys().next().value;
      if (oldest === undefined) break;
      this.trips.delete(oldest);
    }
    this.trips.set(tripId, { expiresAt: now + TRIP_PLACES_MEMORY_TTL_MS, places: known });
  }

  /** The known places among `placeIds`, in that order; unknown ids are skipped. */
  find(tripId: string, placeIds: readonly string[]): Place[] {
    const entry = this.trips.get(tripId);
    if (!entry || entry.expiresAt <= Date.now()) return [];
    return placeIds.flatMap((id) => {
      const place = entry.places.get(id);
      return place ? [place] : [];
    });
  }
}
