import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { templateDescription } from '../descriptions/template-description';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import type { VerificationReason } from '../places/place-verification';
import type { FilteredOutSummary } from '../places/place-verification';
import type { Place } from '../places/place.types';
import { readPlacesConfig } from '../places/places.config';
import { ScheduleResolveService } from '../schedule/schedule-resolve.service';
import { ScheduleService } from '../schedule/schedule.service';
import { MAX_CUSTOM_PLACES, Trip, type TripDocument } from '../trips/trip.schema';
import { PlaceSearchService } from './place-search.service';

/** The neutral name of a custom place whose details cannot be looked up right now. */
export const CUSTOM_PLACE_UNAVAILABLE_NAME = 'מקום שהוספת (הפרטים לא זמינים כרגע)';

export type AddCustomPlaceResponse =
  { status: 'added'; place: Place } | { status: 'already_added' } | { status: 'already_in_bank' };

export type RemoveCustomPlaceResponse = {
  removed: boolean;
  /** The place is in the schedule: its schedule item stays (it is only an id). */
  usedInSchedule: boolean;
};

const SUMMARY_KEY: Record<VerificationReason, keyof FilteredOutSummary['byReason']> = {
  CLOSED_PERMANENTLY: 'closedPermanently',
  CLOSED_TEMPORARILY: 'closedTemporarily',
  STATUS_UNKNOWN: 'unknown',
  MISSING_DATA: 'missingData',
};

/** The ids of a trip's custom places (older trips have none). */
export function customPlaceIds(trip: Pick<Trip, 'customPlaces'>): string[] {
  return (trip.customPlaces ?? []).map((entry) => entry.placeId);
}

/**
 * Places the user added from the bank's search box. Only ids are stored on the trip; the
 * add endpoint accepts only an id the search just returned to this user for this trip.
 */
@Injectable()
export class CustomPlacesService {
  private readonly logger = new Logger(CustomPlacesService.name);
  private readonly source: 'google' | 'fake';

  constructor(
    @InjectModel(Trip.name) private readonly trips: Model<Trip>,
    private readonly search: PlaceSearchService,
    private readonly tripPlaces: TripPlacesMemory,
    private readonly resolver: ScheduleResolveService,
    private readonly schedules: ScheduleService,
    config: ConfigService,
  ) {
    this.source = readPlacesConfig(config).provider;
  }

  async add(userId: string, trip: TripDocument, placeId: string): Promise<AddCustomPlaceResponse> {
    const tripId = String(trip._id);
    // Never trust the browser: the id must come from this user's recent search.
    const returned = this.search.returnedPlace(userId, tripId, placeId);
    if (!returned) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PLACE_NOT_FROM_SEARCH',
        message: 'Search for the place first',
      });
    }
    // The verification rule again, from the search's own data (no new Google call).
    if (returned.status !== 'OPERATIONAL') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PLACE_NOT_OPERATIONAL',
        message: 'The place is not operating',
      });
    }
    if (!returned.place) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'PLACE_NOT_SUPPORTED',
        message: 'The place fits no bank category',
      });
    }
    if (customPlaceIds(trip).includes(placeId)) return { status: 'already_added' };
    if (this.tripPlaces.find(tripId, [placeId]).length > 0) return { status: 'already_in_bank' };

    // One atomic step: no repeat, at most MAX_CUSTOM_PLACES.
    const result = await this.trips
      .updateOne(
        {
          _id: new Types.ObjectId(tripId),
          userId: new Types.ObjectId(userId),
          'customPlaces.placeId': { $ne: placeId },
          [`customPlaces.${MAX_CUSTOM_PLACES - 1}`]: { $exists: false },
        },
        { $push: { customPlaces: { placeId, createdAt: new Date() } } },
      )
      .exec();
    if (result.modifiedCount === 0) {
      const fresh = await this.trips.findById(tripId).lean().exec();
      if (fresh && customPlaceIds(fresh).includes(placeId)) return { status: 'already_added' };
      throw new ConflictException({
        statusCode: 409,
        code: 'CUSTOM_PLACES_LIMIT',
        message: `At most ${MAX_CUSTOM_PLACES} added places per trip`,
      });
    }
    const place: Place = { ...returned.place, custom: true };
    // Like a bank place: details, descriptions and the schedule find it in memory.
    this.tripPlaces.remember(tripId, [place]);
    this.logger.log('custom place added');
    return {
      status: 'added',
      place: { ...place, description: templateDescription(place), descriptionSource: 'template' },
    };
  }

  async remove(
    userId: string,
    trip: TripDocument,
    placeId: string,
  ): Promise<RemoveCustomPlaceResponse> {
    const tripId = String(trip._id);
    const result = await this.trips
      .updateOne(
        { _id: new Types.ObjectId(tripId), userId: new Types.ObjectId(userId) },
        { $pull: { customPlaces: { placeId } } },
      )
      .exec();
    const usedInSchedule = (await this.schedules.placeIds(tripId)).has(placeId);
    return { removed: result.modifiedCount > 0, usedInSchedule };
  }

  /**
   * The bank listing with the trip's custom places merged in (flag `custom`, shown at
   * any radius). Each is resolved like a saved schedule place (memory, then one capped
   * lookup): a place that fails verification is hidden and counted; a failed lookup
   * shows a neutral name instead of failing the bank.
   */
  async mergeIntoBank(
    trip: TripDocument,
    origin: { lat: number; lng: number },
    bank: { places: Place[]; filteredOut: FilteredOutSummary },
  ): Promise<{ places: Place[]; filteredOut: FilteredOutSummary }> {
    const ids = customPlaceIds(trip);
    if (ids.length === 0) return bank;
    const custom = new Set(ids);
    const places = bank.places.map((place) =>
      custom.has(place.id) ? { ...place, custom: true } : place,
    );
    const listed = new Set(places.map((place) => place.id));
    const missing = ids.filter((id) => !listed.has(id));
    if (missing.length === 0) return { places, filteredOut: bank.filteredOut };

    const filteredOut: FilteredOutSummary = {
      total: bank.filteredOut.total,
      byReason: { ...bank.filteredOut.byReason },
    };
    const results = await this.resolver.resolveDetailed(
      String(trip._id),
      origin,
      trip.interests ?? [],
      missing,
    );
    for (const result of results) {
      if ('place' in result) {
        places.push({ ...result.place, custom: true });
      } else if ('hidden' in result) {
        filteredOut.total += 1;
        // A place that fits no category counts with "unknown".
        filteredOut.byReason[
          result.hidden === 'NO_CATEGORY' ? 'unknown' : SUMMARY_KEY[result.hidden]
        ] += 1;
      } else {
        places.push(this.unavailable(result.placeId, trip, origin));
      }
    }
    places.sort((a, b) => a.distanceMeters - b.distanceMeters);
    return { places, filteredOut };
  }

  /** A card that keeps the user's place visible while its details cannot be looked up. */
  private unavailable(
    placeId: string,
    trip: TripDocument,
    origin: { lat: number; lng: number },
  ): Place {
    return {
      id: placeId,
      name: CUSTOM_PLACE_UNAVAILABLE_NAME,
      category: trip.interests?.[0] ?? 'restaurants',
      lat: origin.lat,
      lng: origin.lng,
      distanceMeters: 0,
      source: this.source,
      verified: false,
      custom: true,
      nameUnavailable: true,
    };
  }
}
