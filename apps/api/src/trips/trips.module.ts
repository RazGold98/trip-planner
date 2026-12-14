import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { CustomPlacesController } from '../custom-places/custom-places.controller';
import { CustomPlacesService } from '../custom-places/custom-places.service';
import { PlaceSearchService } from '../custom-places/place-search.service';
import { GoogleApiClient } from '../places/google-api.client';
import {
  FakePlaceSearchSource,
  GooglePlaceSearchSource,
  PlaceSearchSource,
} from '../places/place-search.source';
import { readPlacesConfig } from '../places/places.config';
import { PlacesModule } from '../places/places.module';
import { PlacePhotosModule } from '../place-photos/place-photos.module';
import { DescriptionModule } from '../descriptions/description.module';
import { ScheduleController } from '../schedule/schedule.controller';
import { ScheduleModule } from '../schedule/schedule.module';
import { SearchPlanModule } from '../search-plan/search-plan.module';
import { LocationService } from './location.service';
import { TripLocation, TripLocationSchema } from './trip-location.schema';
import { Trip, TripSchema } from './trip.schema';
import { TripsController } from './trips.controller';
import { ScheduleGeneratorService } from '../schedule-generator/schedule-generator.service';
import { TripBankService } from './trip-bank.service';
import { TripsService } from './trips.service';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Trip.name, schema: TripSchema },
      { name: TripLocation.name, schema: TripLocationSchema },
    ]),
    PlacesModule,
    PlacePhotosModule,
    SearchPlanModule,
    DescriptionModule,
    ScheduleModule,
  ],
  controllers: [TripsController, ScheduleController, CustomPlacesController],
  providers: [
    TripsService,
    LocationService,
    // The bank's search box: Google Text Search, or the fake places (PLACES_PROVIDER=fake).
    {
      provide: PlaceSearchSource,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): PlaceSearchSource =>
        readPlacesConfig(config).provider === 'google'
          ? new GooglePlaceSearchSource(google, config)
          : new FakePlaceSearchSource(),
    },
    PlaceSearchService,
    CustomPlacesService,
    TripBankService,
    ScheduleGeneratorService,
  ],
  exports: [TripsService, LocationService],
})
export class TripsModule {}
