import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import type { Place } from '../places/place.types';
import { PlacesProvider } from '../places/places.provider';
import { CreateTripDto } from './dto/create-trip.dto';
import { SearchPlacesQuery } from './dto/search-places.query';
import { TRIP_INTERESTS, TRIP_PURPOSES } from './trip-options';
import type { TripDocument } from './trip.schema';
import { TripsService } from './trips.service';

@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(
    private readonly tripsService: TripsService,
    private readonly placesProvider: PlacesProvider,
  ) {}

  /** Lists for the website form. Must stay ABOVE @Get(':id'). */
  @Get('options')
  options() {
    return { purposes: TRIP_PURPOSES, interests: TRIP_INTERESTS };
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTripDto): Promise<TripDocument> {
    return this.tripsService.create(user.id, dto);
  }

  @Get()
  findAll(@CurrentUser() user: AuthUser): Promise<TripDocument[]> {
    return this.tripsService.findAllForUser(user.id);
  }

  @Get(':id')
  findOne(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<TripDocument> {
    return this.tripsService.findOneForUser(user.id, id);
  }

  /** Places near the trip's hotel, filtered by the trip's interests. Owner only. */
  @Get(':id/places')
  async findPlaces(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: SearchPlacesQuery,
  ): Promise<Place[]> {
    // Throws 404 if the trip doesn't exist or belongs to someone else.
    const trip = await this.tripsService.findOneForUser(user.id, id);

    if (trip.lat == null || trip.lng == null) {
      throw new BadRequestException('Trip has no coordinates yet');
    }

    return this.placesProvider.searchNearby({
      lat: trip.lat,
      lng: trip.lng,
      radiusMeters: query.radiusMeters,
      interests: trip.interests,
      limit: query.limit,
    });
  }
}
