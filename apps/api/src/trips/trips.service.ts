import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GeocodingService } from '../places/geocoding.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { LocationService } from './location.service';
import { Trip, TripDocument } from './trip.schema';

@Injectable()
export class TripsService {
  private readonly logger = new Logger(TripsService.name);

  constructor(
    @InjectModel(Trip.name) private readonly tripModel: Model<Trip>,
    private readonly geocodingService: GeocodingService,
    private readonly locationService: LocationService,
  ) {}

  async create(userId: string, dto: CreateTripDto): Promise<TripDocument> {
    const startDate = new Date(dto.startDate);
    const endDate = new Date(dto.endDate);

    if (endDate < startDate) {
      throw new BadRequestException('endDate must not be before startDate');
    }

    // lat/lng are never stored on the Trip; they go to TripLocation (expires after 25 days).
    const { lat: dtoLat, lng: dtoLng, ...tripFields } = dto;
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
    return this.tripModel.find({ userId }).sort({ createdAt: -1, id: -1 }).exec();
  }

  async findOneForUser(userId: string, id: string): Promise<TripDocument> {
    const trip = await this.tripModel.findOne({ _id: id, userId }).exec();

    if (!trip) {
      throw new NotFoundException('Trip not found');
    }

    return trip;
  }
}
