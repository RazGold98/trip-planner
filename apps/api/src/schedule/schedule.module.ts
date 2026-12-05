import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { DescriptionModule } from '../descriptions/description.module';
import { GoogleApiClient } from '../places/google-api.client';
import {
  FakePlaceLookupSource,
  GooglePlaceLookupSource,
  PlaceLookupSource,
} from '../places/place-lookup.source';
import { readPlacesConfig } from '../places/places.config';
import { PlacesModule } from '../places/places.module';
import { ScheduleResolveService } from './schedule-resolve.service';
import { TripSchedule, TripScheduleSchema } from './schedule.schema';
import { ScheduleService } from './schedule.service';

/** Trip schedules (stored: place ids and the user's own choices only). */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: TripSchedule.name, schema: TripScheduleSchema }]),
    DescriptionModule,
    PlacesModule,
  ],
  providers: [
    ScheduleService,
    ScheduleResolveService,
    {
      provide: PlaceLookupSource,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): PlaceLookupSource =>
        readPlacesConfig(config).provider === 'google'
          ? new GooglePlaceLookupSource(google, config)
          : new FakePlaceLookupSource(),
    },
  ],
  exports: [ScheduleService, ScheduleResolveService],
})
export class ScheduleModule {}
