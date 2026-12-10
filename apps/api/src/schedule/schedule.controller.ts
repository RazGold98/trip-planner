import { Body, Controller, Get, HttpCode, Param, Post, Put, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OnlyThrottle } from '../common/guards/only-throttle';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { LocationService } from '../trips/location.service';
import { TripsService } from '../trips/trips.service';
import { GenerateScheduleDto } from '../schedule-generator/dto/generate-schedule.dto';
import {
  type GenerateResponse,
  ScheduleGeneratorService,
} from '../schedule-generator/schedule-generator.service';
import { ResolvePlacesDto, SaveScheduleDto } from './dto/save-schedule.dto';
import { type ResolveResult, ScheduleResolveService } from './schedule-resolve.service';
import { ScheduleService, type ScheduleView } from './schedule.service';

/** The trip's schedule (owner only: 404 otherwise). Declared in TripsModule. */
@Controller('trips')
@UseGuards(JwtAuthGuard)
export class ScheduleController {
  constructor(
    private readonly trips: TripsService,
    private readonly schedules: ScheduleService,
    private readonly resolver: ScheduleResolveService,
    private readonly locations: LocationService,
    private readonly generator: ScheduleGeneratorService,
  ) {}

  /**
   * "בנה לי לוז": a full schedule from the bank (deterministic for a seed; random seed when
   * none is sent). Does NOT save: the page applies it with PUT /schedule. 422
   * NOT_ENOUGH_PLACES when the bank has fewer than 3 places; 503 at Google's daily cap.
   */
  @Post(':id/schedule/generate')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('generate')
  async generate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: GenerateScheduleDto,
  ): Promise<GenerateResponse> {
    const trip = await this.trips.findOneForUser(user.id, id);
    return this.generator.generate(trip, dto);
  }

  /** The saved plan. No Google request: place data only from the server's memory. */
  @Get(':id/schedule')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<ScheduleView> {
    const trip = await this.trips.findOneForUser(user.id, id);
    return this.schedules.get(trip);
  }

  /** Replaces the whole plan (409 with the current plan when `version` is stale). */
  @Put(':id/schedule')
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('schedule')
  async save(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: SaveScheduleDto,
  ): Promise<ScheduleView> {
    const trip = await this.trips.findOneForUser(user.id, id);
    return this.schedules.save(trip, user.id, dto);
  }

  /**
   * Place data for up to 10 schedule items the server no longer has in memory. Ids
   * not in the trip's schedule are skipped. Never a 5xx: a place that is gone comes back
   * as { placeId, unavailable: true }, a lookup that failed this time (cap, Google down,
   * no hotel position) as { placeId, lookupFailed: true }.
   */
  @Post(':id/places/resolve')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('resolve')
  async resolve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: ResolvePlacesDto,
  ): Promise<{ results: ResolveResult[] }> {
    const trip = await this.trips.findOneForUser(user.id, id);
    const scheduled = await this.schedules.placeIds(id);
    const wanted = dto.placeIds.filter((placeId) => scheduled.has(placeId));
    if (wanted.length === 0) return { results: [] };

    // The hotel position (for distances); without it, every lookup fails for now.
    const origin = await this.locations.getOrResolve(trip).catch(() => null);
    return { results: await this.resolver.resolve(id, origin, trip.interests, wanted) };
  }
}
