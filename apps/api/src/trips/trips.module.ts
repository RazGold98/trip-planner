import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { PlacesModule } from '../places/places.module';
import { DescriptionModule } from '../descriptions/description.module';
import { ScheduleController } from '../schedule/schedule.controller';
import { ScheduleModule } from '../schedule/schedule.module';
import { SearchPlanModule } from '../search-plan/search-plan.module';
import { LocationService } from './location.service';
import { TripLocation, TripLocationSchema } from './trip-location.schema';
import { Trip, TripSchema } from './trip.schema';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Trip.name, schema: TripSchema },
      { name: TripLocation.name, schema: TripLocationSchema },
    ]),
    PlacesModule,
    SearchPlanModule,
    DescriptionModule,
    ScheduleModule,
  ],
  controllers: [TripsController, ScheduleController],
  providers: [TripsService, LocationService],
  exports: [TripsService, LocationService],
})
export class TripsModule {}
