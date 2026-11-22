import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { CreateTripDto } from './dto/create-trip.dto';
import { TRIP_INTERESTS, TRIP_PURPOSES } from './trip-options';
import type { TripDocument } from './trip.schema';
import { TripsService } from './trips.service';

@Controller('trips')
@UseGuards(JwtAuthGuard)
export class TripsController {
  constructor(private readonly tripsService: TripsService) {}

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
}
