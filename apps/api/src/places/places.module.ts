import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FakePlacesProvider } from './fake-places.provider';
import { GeocodingService } from './geocoding.service';
import { GoogleApiClient } from './google-api.client';
import { GooglePlacesProvider } from './google-places.provider';
import { GoogleQuotaService } from './google-quota.service';
import { readPlacesConfig } from './places.config';
import { PlacesProvider } from './places.provider';

@Module({
  providers: [
    // One shared counter and one HTTP client for every Google call.
    GoogleQuotaService,
    GoogleApiClient,
    GeocodingService,
    // Callers inject PlacesProvider; PLACES_PROVIDER (default 'fake') decides which one they get.
    {
      provide: PlacesProvider,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): PlacesProvider =>
        readPlacesConfig(config).provider === 'google'
          ? new GooglePlacesProvider(google, config)
          : new FakePlacesProvider(),
    },
  ],
  exports: [PlacesProvider, GeocodingService],
})
export class PlacesModule {}
