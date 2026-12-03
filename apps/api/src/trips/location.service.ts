import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { GeocodingService } from '../places/geocoding.service';
import { HotelAutocompleteService, type LatLng } from '../places/hotel-autocomplete.service';
import type { Trip } from './trip.schema';
import {
  TRIP_LOCATION_TTL_MS,
  TripLocation,
  type TripLocationSource,
} from './trip-location.schema';

type TripForLocation = Pick<
  Trip,
  'hotelName' | 'hotelAddress' | 'destinationCity' | 'destinationCountry' | 'googlePlaceId'
> & { _id: Types.ObjectId | string };

/** Free text for geocoding: hotel, address, city, country (empty parts skipped). */
export function hotelSearchText(trip: Omit<TripForLocation, '_id' | 'googlePlaceId'>): string {
  return [trip.hotelName, trip.hotelAddress, trip.destinationCity, trip.destinationCountry]
    .filter(Boolean)
    .join(', ');
}

/** Hotel coordinates of a trip, cached in TripLocation for TRIP_LOCATION_TTL_DAYS. */
@Injectable()
export class LocationService {
  constructor(
    @InjectModel(TripLocation.name) private readonly locationModel: Model<TripLocation>,
    private readonly geocoding: GeocodingService,
    private readonly hotels: HotelAutocompleteService,
  ) {}

  /** Stores (or replaces) the trip's coordinates with a fresh expiry. */
  async save(
    tripId: Types.ObjectId | string,
    { lat, lng }: LatLng,
    source: TripLocationSource,
  ): Promise<void> {
    const fetchedAt = new Date();
    const expiresAt = new Date(fetchedAt.getTime() + TRIP_LOCATION_TTL_MS);
    const id = new Types.ObjectId(String(tripId));
    await this.locationModel
      .updateOne(
        { tripId: id },
        { $set: { tripId: id, lat, lng, source, fetchedAt, expiresAt } },
        { upsert: true, runValidators: true },
      )
      .exec();
  }

  /** Forgets the stored location, so the next getOrResolve looks it up again. */
  async remove(tripId: Types.ObjectId | string): Promise<void> {
    await this.locationModel.deleteOne({ tripId: new Types.ObjectId(String(tripId)) }).exec();
  }

  /**
   * The stored location if there is a live one; otherwise resolves it (Place Details
   * by googlePlaceId, else geocoding of the hotel text), stores it and returns it.
   * Null when nothing is found. Google errors (502/503) are passed on.
   */
  async getOrResolve(trip: TripForLocation): Promise<LatLng | null> {
    const tripId = new Types.ObjectId(String(trip._id));

    // MongoDB's TTL monitor runs about once a minute, so also skip expired leftovers.
    const stored = await this.locationModel
      .findOne({ tripId, expiresAt: { $gt: new Date() } })
      .lean()
      .exec();
    if (stored) return { lat: stored.lat, lng: stored.lng };

    let resolved: LatLng | null;
    let source: TripLocationSource;
    if (trip.googlePlaceId) {
      resolved = await this.hotels.getHotelLocation(trip.googlePlaceId);
      source = 'place_details';
    } else {
      const result = await this.geocoding.geocode(hotelSearchText(trip));
      resolved = result ? { lat: result.lat, lng: result.lng } : null;
      source = 'geocoding';
    }

    if (!resolved) return null;
    await this.save(tripId, resolved, source);
    return resolved;
  }
}
