import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { SkipThrottle } from '@nestjs/throttler';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ParsePlaceIdPipe } from '../common/pipes/parse-place-id.pipe';
import { PlaceHoursService, type PlaceHoursResponse } from '../places/place-hours.service';
import { DescriptionService, type DescriptionsResponse } from '../descriptions/description.service';
import { DescribePlacesDto } from '../descriptions/dto/describe-places.dto';
import { templateDescription } from '../descriptions/template-description';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import {
  PersonalizedPlacesService,
  type TripPlacesResponse,
} from '../search-plan/personalized-places.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDto } from './dto/update-trip.dto';
import { LocationService } from './location.service';
import { SearchPlacesQuery } from './dto/search-places.query';
import { TRIP_INTERESTS, TRIP_PURPOSES } from './trip-options';
import type { TripDocument } from './trip.schema';
import { TripsService } from './trips.service';

@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(
    private readonly tripsService: TripsService,
    private readonly personalizedPlaces: PersonalizedPlacesService,
    private readonly locationService: LocationService,
    private readonly placeHours: PlaceHoursService,
    private readonly descriptions: DescriptionService,
    private readonly tripPlaces: TripPlacesMemory,
  ) {}

  /**
   * Short Hebrew descriptions for up to 40 of the trip's places (by id). The places are
   * looked up in what GET /places last sent for this trip (unknown ids are skipped), so
   * no place data from the browser is used. One checked LLM call per request; the
   * template for anything rejected or when the LLM is unavailable. Owner only.
   */
  @Post(':id/places/descriptions')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @SkipThrottle({ auth: true, destinations: true, hours: true })
  async placeDescriptions(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: DescribePlacesDto,
  ): Promise<DescriptionsResponse> {
    await this.tripsService.findOneForUser(user.id, id);
    return this.descriptions.describe(id, dto.placeIds);
  }

  /**
   * Opening hours of one place, for the future schedule screen (not used by the web yet).
   * Owner of the trip only (404 otherwise). One place per call, never in bulk; rate
   * limited per user and capped per day (GOOGLE_HOURS_MAX_REQUESTS_PER_DAY). Without
   * hours, or when a cap is reached: { available: false, message: "אין שעות פתיחה זמינות" }.
   */
  @Get(':id/places/:placeId/hours')
  @UseGuards(UserThrottlerGuard)
  @SkipThrottle({ auth: true, destinations: true, descriptions: true })
  async placeOpeningHours(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('placeId', ParsePlaceIdPipe) placeId: string,
  ): Promise<PlaceHoursResponse> {
    await this.tripsService.findOneForUser(user.id, id);
    return this.placeHours.getHours(placeId);
  }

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

  /** Updates only the fields sent. Owner only: 404 otherwise. */
  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTripDto,
  ): Promise<TripDocument> {
    return this.tripsService.update(user.id, id, dto);
  }

  /** Deletes the trip and its stored location. Owner only: 404 otherwise. */
  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    await this.tripsService.remove(user.id, id);
  }

  /**
   * Places near the trip's hotel, filtered by the trip's interests, plus the places
   * found by the trip's search plan (marked `personalized`). Owner only.
   */
  @Get(':id/places')
  async findPlaces(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: SearchPlacesQuery,
  ): Promise<TripPlacesResponse> {
    // Throws 404 if the trip doesn't exist or belongs to someone else.
    const trip = await this.tripsService.findOneForUser(user.id, id);

    const location = await this.locationService.getOrResolve(trip);
    if (!location) {
      throw new BadRequestException('Trip has no coordinates yet');
    }

    const result = await this.personalizedPlaces.findPlaces(trip, {
      lat: location.lat,
      lng: location.lng,
      radiusMeters: query.radiusMeters,
      limit: query.limit,
      cuisines: query.cuisines,
    });
    // Remembered for the descriptions endpoint (memory only), with the template text.
    this.tripPlaces.remember(id, result.places);
    return {
      ...result,
      places: result.places.map((place) => ({
        ...place,
        description: templateDescription(place),
        descriptionSource: 'template' as const,
      })),
    };
  }
}
