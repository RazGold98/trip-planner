import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OnlyThrottle } from '../common/guards/only-throttle';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ParsePlaceIdPipe } from '../common/pipes/parse-place-id.pipe';
import { LocationService } from '../trips/location.service';
import { TripsService } from '../trips/trips.service';
import {
  type AddCustomPlaceResponse,
  customPlaceIds,
  CustomPlacesService,
  type RemoveCustomPlaceResponse,
} from './custom-places.service';
import { AddCustomPlaceDto, PlaceSearchQuery } from './dto/place-search.query';
import { type PlaceSearchResponse, PlaceSearchService } from './place-search.service';

/** The bank's search box: find a place by name, add it to the trip's bank, remove it. */
@Controller('trips')
@UseGuards(JwtAuthGuard)
export class CustomPlacesController {
  constructor(
    private readonly trips: TripsService,
    private readonly locations: LocationService,
    private readonly search: PlaceSearchService,
    private readonly customPlaces: CustomPlacesService,
  ) {}

  /**
   * Up to 5 places matching `q` within 25 km of the hotel (one Google Text Search, cached
   * 10 minutes). Owner only (404 otherwise), 10 a minute per user, capped per day
   * (GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY and the shared cap: 503).
   */
  @Get(':id/places/search')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('placeSearch')
  async searchPlaces(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: PlaceSearchQuery,
  ): Promise<PlaceSearchResponse> {
    const trip = await this.trips.findOneForUser(user.id, id);
    const origin = await this.locations.getOrResolve(trip);
    if (!origin) throw new BadRequestException('Trip has no coordinates yet');
    return this.search.search(
      user.id,
      { id, interests: trip.interests ?? [], customPlaceIds: customPlaceIds(trip) },
      origin,
      query.q,
    );
  }

  /** Adds a place the user's search just returned (its id only). Owner only. */
  @Post(':id/custom-places')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('customPlaces')
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: AddCustomPlaceDto,
  ): Promise<AddCustomPlaceResponse> {
    const trip = await this.trips.findOneForUser(user.id, id);
    return this.customPlaces.add(user.id, trip, dto.placeId);
  }

  /** Removes an added place (a schedule item with it stays, and the answer says so). */
  @Delete(':id/custom-places/:placeId')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('customPlaces')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('placeId', ParsePlaceIdPipe) placeId: string,
  ): Promise<RemoveCustomPlaceResponse> {
    const trip = await this.trips.findOneForUser(user.id, id);
    return this.customPlaces.remove(user.id, trip, placeId);
  }
}
