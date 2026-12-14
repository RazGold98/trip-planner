import {
  NotFoundException,
  ServiceUnavailableException,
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
import { OnlyThrottle } from '../common/guards/only-throttle';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ParsePlaceIdPipe } from '../common/pipes/parse-place-id.pipe';
import { ParsePhotoIndexPipe } from '../common/pipes/parse-photo-index.pipe';
import {
  NO_DETAILS_MESSAGE,
  PlaceDetailsService,
  type PlaceDetailsResponse,
} from '../places/place-details.service';
import {
  PlacePhotosService,
  type PlaceThumbnailResult,
} from '../place-photos/place-photos.service';
import { DescriptionService, type DescriptionsResponse } from '../descriptions/description.service';
import { DescribePlacesDto } from '../descriptions/dto/describe-places.dto';
import { templateDescription } from '../descriptions/template-description';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import type { TripPlacesResponse } from '../search-plan/personalized-places.service';
import { CreateTripDto } from './dto/create-trip.dto';
import { UpdateTripDto } from './dto/update-trip.dto';
import { TripBankService } from './trip-bank.service';
import { SearchPlacesQuery } from './dto/search-places.query';
import { TRIP_INTERESTS, TRIP_PURPOSES } from './trip-options';
import type { TripDocument } from './trip.schema';
import { TripsService } from './trips.service';
import type { LatLng } from '../places/geo';

@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(
    private readonly tripsService: TripsService,
    private readonly bank: TripBankService,
    private readonly placeDetails: PlaceDetailsService,
    private readonly placePhotos: PlacePhotosService,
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
  @OnlyThrottle('descriptions')
  async placeDescriptions(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: DescribePlacesDto,
  ): Promise<DescriptionsResponse> {
    await this.tripsService.findOneForUser(user.id, id);
    return this.descriptions.describe(id, dto.placeIds);
  }

  /**
   * Details of ONE place (after the user clicks its card): Google's summary, hours,
   * contact, rating, Maps link and photo list. Only for a place the server sent for
   * this trip in the last minutes (else NOT_AVAILABLE, no Google call). Owner only
   * (404 otherwise), 20 a minute per user, capped per day
   * (GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY). Never a 5xx because of Google.
   */
  @Get(':id/places/:placeId/details')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('details')
  async placeDetailsFor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('placeId', ParsePlaceIdPipe) placeId: string,
  ): Promise<PlaceDetailsResponse> {
    await this.tripsService.findOneForUser(user.id, id);
    if (this.tripPlaces.find(id, [placeId]).length === 0) {
      return { available: false, reason: 'NOT_AVAILABLE', message: NO_DETAILS_MESSAGE };
    }
    return this.placeDetails.getDetails(placeId);
  }

  /**
   * A temporary Google address for photo `index` (0 to 3) of a place whose details
   * were just opened (else 404, no Google call). Answers JSON { url }; the image itself
   * loads from Google and the API key never reaches the browser. Owner only, 60 a
   * minute per user, capped per day (GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY).
   */
  @Get(':id/places/:placeId/photos/:index')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('photos')
  async placePhoto(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('placeId', ParsePlaceIdPipe) placeId: string,
    @Param('index', ParsePhotoIndexPipe) index: number,
  ): Promise<{ url: string }> {
    await this.tripsService.findOneForUser(user.id, id);
    if (this.tripPlaces.find(id, [placeId]).length === 0) {
      throw new NotFoundException('Photo not available');
    }
    const result = await this.placeDetails.getPhotoUrl(placeId, index);
    if (result.ok) return { url: result.url };
    if (result.reason === 'DAILY_LIMIT') {
      throw new ServiceUnavailableException('Daily photo limit reached');
    }
    throw new NotFoundException('Photo not available');
  }

  /**
   * A small photo of a scheduled place, for the timeline (TIMELINE_PLACE_PHOTOS, default
   * off: then { available: false, reason: 'OFF' } and no lookup). Only for a place the
   * server sent for this trip lately. A stored Wikimedia Commons photo when there is one
   * (source 'wikimedia', with author and license), else Google's first photo (source
   * 'google', temporary address and authors; capped per day by
   * GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY). Owner only, 60 a minute per user (with the
   * details photos). Never a 5xx.
   */
  @Get(':id/places/:placeId/thumbnail')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('photos')
  async placeThumbnail(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('placeId', ParsePlaceIdPipe) placeId: string,
  ): Promise<PlaceThumbnailResult> {
    if (!this.placeDetails.thumbnailsOn) return { available: false, reason: 'OFF' };
    await this.tripsService.findOneForUser(user.id, id);
    const [place] = this.tripPlaces.find(id, [placeId]);
    if (!place) return { available: false, reason: 'NOT_AVAILABLE' };
    return this.placePhotos.getThumbnail(place);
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
   * `origin` is the hotel's position from the stored TripLocation (same expiry), for the
   * day map: nothing new is stored and no extra Google request is made for it.
   */
  @Get(':id/places')
  async findPlaces(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: SearchPlacesQuery,
  ): Promise<TripPlacesResponse & { origin: LatLng }> {
    // Throws 404 if the trip doesn't exist or belongs to someone else.
    const trip = await this.tripsService.findOneForUser(user.id, id);
    const { places, filteredOut, origin } = await this.bank.load(trip, {
      radiusMeters: query.radiusMeters,
      limit: query.limit,
      cuisines: query.cuisines,
    });
    // With the template text.
    const result = { places, filteredOut };
    return {
      ...result,
      places: result.places.map((place) => ({
        ...place,
        description: templateDescription(place),
        descriptionSource: 'template' as const,
      })),
      origin: { lat: origin.lat, lng: origin.lng },
    };
  }
}
