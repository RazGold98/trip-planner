import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import type { PlaceDetailsResponse } from '../places/place-details.service';
import { PlaceDetailsService } from '../places/place-details.service';
import type { Place } from '../places/place.types';
import { PlacesProvider } from '../places/places.provider';
import { ScheduleResolveService } from '../schedule/schedule-resolve.service';
import { isBlock, ScheduleService } from '../schedule/schedule.service';
import { tripDayCount } from '../schedule/trip-days';
import { LocationService } from '../trips/location.service';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';
import type { TripDocument } from '../trips/trip.schema';
import { TripsService } from '../trips/trips.service';

/** Google lookups (Place Details, minimal fields) for one get_schedule, like a Telegram send. */
export const MAX_NAME_LOOKUPS = 20;
/** search_nearby looks this far from the hotel (meters). */
export const NEARBY_RADIUS_METERS = 3000;

/** The trip as the agent sees it (the user's own data only). */
export type AgentTrip = {
  id: string;
  city: string;
  country: string;
  hotelName: string;
  hotelAddress?: string;
  /** The hotel's Google place id (allowed to store), for its location. */
  googlePlaceId?: string;
  startDate: Date | string;
  endDate: Date | string;
  dayCount: number;
  interests: TripInterest[];
  /** Places the user added to the bank with its search box (ids only). */
  customPlaceIds?: string[];
  /** The destination's IANA zone (missing on old trips). */
  timeZone?: string;
};

export type AgentScheduleItem = {
  /** Server-made UUID; missing only on an item that is about to be added. */
  itemId?: string;
  dayIndex: number;
  order: number;
  kind: 'place' | 'block';
  time?: string;
  note?: string;
  placeId?: string;
  blockType?: string;
  title?: string;
};

/** What the agent may say about a place (in memory only, never stored). */
export type AgentPlace = {
  id: string;
  name: string;
  category?: string;
  address?: string;
  distanceMeters?: number;
  rating?: number;
};

/** The stored schedule and its version (for the optimistic check on approve). */
/**
 * The stored schedule and its version (for the optimistic check on approve). `items` are
 * the trip's days only; `outsideTrip` counts stored items on days after the trip's last
 * day (left when the dates were shortened): a save from here would drop them.
 */
export type ScheduleSnapshot = {
  version: number;
  items: AgentScheduleItem[];
  outsideTrip: number;
};

export type SaveOutcome = 'saved' | 'conflict' | 'trip_not_available' | 'invalid';

export type NearbyRequest = { query?: string; category?: TripInterest; maxResults: number };

/** Thrown when a Google daily cap is used up (the tool tells the model so). */
export class GoogleLimitError extends Error {
  constructor() {
    super('Google daily limit reached');
    this.name = 'GoogleLimitError';
  }
}

/**
 * Where the agent's tools read from. The Nest implementation uses the app's services
 * (with their caps and memory caches); the eval script uses a fixture.
 */
export abstract class AgentData {
  /** The trip when it belongs to the user, else null (checked on every tool call). */
  abstract trip(userId: string, tripId: string): Promise<AgentTrip | null>;
  /** The stored schedule items, ordered by day and order. */
  async schedule(trip: AgentTrip): Promise<AgentScheduleItem[]> {
    return (await this.snapshot(trip)).items;
  }
  /** The schedule items with the stored version. */
  abstract snapshot(trip: AgentTrip): Promise<ScheduleSnapshot>;
  /**
   * Replaces the schedule through the schedule service (its checks and its version test),
   * after checking again that the trip belongs to the user. Never writes the collection
   * directly.
   */
  abstract saveSchedule(
    userId: string,
    tripId: string,
    baseVersion: number,
    items: readonly AgentScheduleItem[],
  ): Promise<SaveOutcome>;
  /** Known places among `placeIds` (memory first, then capped lookups). Never throws. */
  abstract places(trip: AgentTrip, placeIds: readonly string[]): Promise<Map<string, AgentPlace>>;
  /** Places among `placeIds` the server already has in memory (no lookup, no Google call). */
  abstract knownPlaces(trip: AgentTrip, placeIds: readonly string[]): Map<string, AgentPlace>;
  /** Place details (hours, rating...) through the details service and its caps. */
  abstract details(placeId: string): Promise<PlaceDetailsResponse>;
  /** Verified places near the hotel. Throws GoogleLimitError when a cap is used up. */
  abstract nearby(trip: AgentTrip, request: NearbyRequest): Promise<AgentPlace[]>;
}

export function toAgentTrip(trip: TripDocument): AgentTrip {
  return {
    id: String(trip._id),
    city: trip.destinationCity,
    country: trip.destinationCountry,
    hotelName: trip.hotelName,
    ...(trip.hotelAddress ? { hotelAddress: trip.hotelAddress } : {}),
    ...(trip.googlePlaceId ? { googlePlaceId: trip.googlePlaceId } : {}),
    startDate: trip.startDate,
    endDate: trip.endDate,
    dayCount: tripDayCount(trip.startDate, trip.endDate),
    interests: [...(trip.interests ?? [])],
    customPlaceIds: (trip.customPlaces ?? []).map((entry) => entry.placeId),
    ...(trip.destinationTimeZone ? { timeZone: trip.destinationTimeZone } : {}),
  };
}

function toAgentPlace(place: Place): AgentPlace {
  return {
    id: place.id,
    name: place.name,
    category: place.subcategory ? `${place.category}/${place.subcategory}` : place.category,
    ...(place.address ? { address: place.address } : {}),
    distanceMeters: place.distanceMeters,
    ...(place.rating !== undefined ? { rating: place.rating } : {}),
  };
}

const isQuotaError = (err: unknown) => (err as { getStatus?: () => number })?.getStatus?.() === 503;

@Injectable()
export class ServiceAgentData extends AgentData {
  private readonly logger = new Logger('AgentData');

  constructor(
    private readonly trips: TripsService,
    private readonly schedules: ScheduleService,
    private readonly resolver: ScheduleResolveService,
    private readonly locations: LocationService,
    private readonly tripPlaces: TripPlacesMemory,
    private readonly detailsService: PlaceDetailsService,
    private readonly placesProvider: PlacesProvider,
  ) {
    super();
  }

  /** Owned trips only: findOneForUser filters by the owner (404 otherwise). */
  private async document(userId: string, tripId: string): Promise<TripDocument | null> {
    if (!isValidObjectId(tripId)) return null;
    try {
      return await this.trips.findOneForUser(userId, tripId);
    } catch {
      return null;
    }
  }

  async trip(userId: string, tripId: string): Promise<AgentTrip | null> {
    const doc = await this.document(userId, tripId);
    return doc ? toAgentTrip(doc) : null;
  }

  async snapshot(trip: AgentTrip): Promise<ScheduleSnapshot> {
    const view = await this.schedules.get({
      _id: trip.id,
      startDate: new Date(trip.startDate),
      endDate: new Date(trip.endDate),
    });
    const items = view.items.map((item): AgentScheduleItem => ({
      itemId: item.itemId,
      dayIndex: item.dayIndex,
      order: item.order,
      kind: isBlock(item) ? 'block' : 'place',
      ...(item.time ? { time: item.time } : {}),
      ...(item.note ? { note: item.note } : {}),
      ...(isBlock(item)
        ? { blockType: item.blockType ?? 'CUSTOM', ...(item.title ? { title: item.title } : {}) }
        : { placeId: item.placeId ?? '' }),
    }));
    return { version: view.version, items, outsideTrip: view.droppedCount };
  }

  async places(trip: AgentTrip, placeIds: readonly string[]): Promise<Map<string, AgentPlace>> {
    const ids = [...new Set(placeIds.filter(Boolean))];
    const found = new Map<string, AgentPlace>();
    for (const place of this.tripPlaces.find(trip.id, ids))
      found.set(place.id, toAgentPlace(place));
    const missing = ids.filter((id) => !found.has(id)).slice(0, MAX_NAME_LOOKUPS);
    if (missing.length === 0) return found;
    try {
      const origin = await this.hotel(trip);
      if (!origin) return found;
      for (const result of await this.resolver.resolve(trip.id, origin, trip.interests, missing)) {
        if ('place' in result) found.set(result.placeId, toAgentPlace(result.place));
      }
    } catch (err) {
      this.logger.warn(`agent place names unavailable (${(err as Error)?.name ?? 'Error'})`);
    }
    return found;
  }

  knownPlaces(trip: AgentTrip, placeIds: readonly string[]): Map<string, AgentPlace> {
    return new Map(
      this.tripPlaces.find(trip.id, placeIds).map((place) => [place.id, toAgentPlace(place)]),
    );
  }

  async saveSchedule(
    userId: string,
    tripId: string,
    baseVersion: number,
    items: readonly AgentScheduleItem[],
  ): Promise<SaveOutcome> {
    const trip = await this.document(userId, tripId);
    if (!trip) return 'trip_not_available';
    try {
      await this.schedules.save(trip, userId, {
        version: baseVersion,
        items: items.map((item) => ({
          ...(item.itemId ? { itemId: item.itemId } : {}),
          kind: item.kind,
          dayIndex: item.dayIndex,
          order: item.order,
          ...(item.time ? { time: item.time } : {}),
          ...(item.note ? { note: item.note } : {}),
          ...(item.kind === 'place'
            ? { placeId: item.placeId }
            : {
                blockType: item.blockType as never,
                ...(item.blockType === 'CUSTOM' && item.title ? { title: item.title } : {}),
              }),
        })),
      });
      return 'saved';
    } catch (err) {
      if (err instanceof ConflictException) return 'conflict';
      if (err instanceof BadRequestException) return 'invalid';
      throw err;
    }
  }

  details(placeId: string): Promise<PlaceDetailsResponse> {
    return this.detailsService.getDetails(placeId);
  }

  async nearby(trip: AgentTrip, request: NearbyRequest): Promise<AgentPlace[]> {
    let origin: { lat: number; lng: number } | null;
    try {
      origin = await this.hotel(trip);
    } catch (err) {
      if (isQuotaError(err)) throw new GoogleLimitError();
      throw err;
    }
    if (!origin) return [];
    const base = { lat: origin.lat, lng: origin.lng, radiusMeters: NEARBY_RADIUS_METERS };
    let places: Place[];
    try {
      places = request.query
        ? await this.placesProvider.searchText({
            ...base,
            // One Text Search request. Any of our categories may match a free query.
            queries: [
              {
                interest: request.category ?? trip.interests[0] ?? TRIP_INTERESTS[0],
                query: request.query,
              },
            ],
            interests: request.category ? [request.category] : [...TRIP_INTERESTS],
          })
        : await this.placesProvider.searchNearby({
            ...base,
            interests: request.category ? [request.category] : [],
            limit: request.maxResults,
          });
    } catch (err) {
      if (isQuotaError(err)) throw new GoogleLimitError();
      throw err;
    }
    // The provider returns only places that pass the verification rule (OPERATIONAL).
    const chosen = places.slice(0, request.maxResults);
    // Like the bank: the server remembers what it showed (memory only), so later names
    // and descriptions need no new lookup.
    this.tripPlaces.remember(trip.id, chosen);
    return chosen.map(toAgentPlace);
  }

  /** The hotel's coordinates (stored for 30 days; else one geocoding / Place Details call). */
  private hotel(trip: AgentTrip): Promise<{ lat: number; lng: number } | null> {
    return this.locations.getOrResolve({
      _id: trip.id,
      hotelName: trip.hotelName,
      hotelAddress: trip.hotelAddress,
      googlePlaceId: trip.googlePlaceId,
      destinationCity: trip.city,
      destinationCountry: trip.country,
    });
  }
}
