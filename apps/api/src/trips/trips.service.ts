import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GeocodingService } from '../places/geocoding.service';
import { ScheduleService } from '../schedule/schedule.service';
import { SearchPlanService } from '../search-plan/search-plan.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDto } from './dto/update-trip.dto';
import { LocationService } from './location.service';
import { normalizeInterests, type TripInterest } from './trip-options';
import { Trip, TripDocument } from './trip.schema';

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    @InjectModel(Trip.name) private readonly tripModel: Model<Trip>,
    private readonly geocodingService: GeocodingService,
    private readonly locationService: LocationService,
    private readonly searchPlans: SearchPlanService,
    private readonly schedules: ScheduleService,
  ) {}

  async create(userId: string, dto: CreateTripDto): Promise<TripDocument> {
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);

    if (endDate < startDate) {
      throw new BadRequestException('endDate must not be before startDate');
    }

    // lat/lng are never stored on the Trip; they go to TripLocation (expires after 25 days).
    const { lat: dtoLat, lng: dtoLng, arrivalTime, departureTime, ...rest } = dto;
    // A time sent as null (none) is simply not stored.
    const tripFields = {
      ...rest,
      ...(arrivalTime ? { arrivalTime } : {}),
      ...(departureTime ? { departureTime } : {}),
    };
    let lat = dtoLat;
    let lng = dtoLng;
    // Coordinates sent with the trip come from the hotel the user picked (Place Details).
    let source: 'place_details' | 'geocoding' = 'place_details';

    if (lat === undefined || lng === undefined) {
      const searchText = [
        dto.hotelName,
        dto.hotelAddress,
        dto.destinationCity,
        dto.destinationCountry,
      ]
        .filter(Boolean)
        .join(', ');

      try {
        const result = await this.geocodingService.geocode(searchText);
        if (result) {
          lat = result.lat;
          lng = result.lng;
          source = 'geocoding';
        }
      } catch {
        // Geocoding failed (quota, network): save the trip without coordinates.
      }
    }

    const trip = await this.tripModel.create({ ...tripFields, userId, startDate, endDate });

    if (lat !== undefined && lng !== undefined) {
      try {
        await this.locationService.save(trip._id, { lat, lng }, source);
      } catch {
        // The trip is saved; GET /trips/:id/places resolves the location again later.
        this.logger.warn('Could not store the trip location');
      }
    }

    return trip;
  }

  async findAllForUser(userId: string): Promise<TripDocument[]> {
    const trips = await this.tripModel.find({ userId }).sort({ createdAt: -1, id: -1 }).exec();
    return trips.map(withCurrentInterests);
  }

  async findOneForUser(userId: string, id: string): Promise<TripDocument> {
    const trip = await this.tripModel.findOne({ _id: id, userId }).exec();

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    return withCurrentInterests(trip);
  }

  /**
   * Updates only the fields sent. Owner only (404 otherwise). A change to the hotel
   * or destination forgets the stored location; new lat/lng (a newly picked hotel)
   * are stored in TripLocation, never on the Trip.
   */
  async update(userId: string, id: string, dto: UpdateTripDto): Promise<TripDocument> {
    const existing = await this.findOneForUser(userId, id);

    const startDate = dto.startDate ? new Date(dto.startDate) : existing.startDate;
    const endDate = dto.endDate ? new Date(dto.endDate) : existing.endDate;
    if (endDate < startDate) {
      throw new BadRequestException('endDate must not be before startDate');
    }

    const { lat, lng, ...fields } = dto;
    const set: Record<string, unknown> = {};
    const unset: Record<string, ''> = {};
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) continue;
      if (CLEARABLE_FIELDS.has(key) && (value === null || value === '')) unset[key] = '';
      else set[key] = value;
    }
    if (dto.startDate) set.startDate = startDate;
    if (dto.endDate) set.endDate = endDate;

    // Changed = sent, and different from what is stored (a cleared field counts as '').
    const hotelChanged = LOCATION_FIELDS.some((key) => {
      if (!(key in set) && !(key in unset)) return false;
      const next = key in set ? set[key] : '';
      return next !== (existing[key] ?? '');
    });

    const updated = await this.tripModel
      .findOneAndUpdate(
        { _id: id, userId },
        {
          ...(Object.keys(set).length ? { $set: set } : {}),
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        { new: true, runValidators: true },
      )
      .exec();
    if (!updated) {
      throw new NotFoundException('Trip not found');
    }

    try {
      if (hotelChanged) await this.locationService.remove(updated._id);
      if (lat !== undefined && lng !== undefined) {
        await this.locationService.save(updated._id, { lat, lng }, 'place_details');
      }
    } catch {
      // The trip is saved; a missing or stale location is resolved again on the next places request.
      this.logger.warn('Could not update the trip location');
    }

    return withCurrentInterests(updated);
  }

  /** Deletes the trip, its stored location, search plan and schedule. Owner only (404 otherwise). */
  async remove(userId: string, id: string): Promise<void> {
    const result = await this.tripModel.deleteOne({ _id: id, userId }).exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException('Trip not found');
    }
    await this.locationService.remove(id);
    await this.searchPlans.remove(id);
    await this.schedules.remove(id);
  }
}

/** Optional text fields that PATCH can clear with "" or null. */
const CLEARABLE_FIELDS = new Set([
  'hotelAddress',
  'googlePlaceId',
  'notes',
  'arrivalTime',
  'departureTime',
]);

/** Fields that decide where the hotel is: a change means the stored location is stale. */
const LOCATION_FIELDS = [
  'hotelName',
  'hotelAddress',
  'destinationCity',
  'destinationCountry',
  'googlePlaceId',
] as const;

/**
 * Old trips may still hold removed interest values (e.g. fine_dining). Map them in
 * the returned document only; the database is changed the next time the trip is updated.
 */
function withCurrentInterests(trip: TripDocument): TripDocument {
  const current = normalizeInterests(trip.interests) as TripInterest[];
  if (current.length !== trip.interests.length || current.some((v, i) => v !== trip.interests[i])) {
    trip.interests = current;
  }
  return trip;
}
