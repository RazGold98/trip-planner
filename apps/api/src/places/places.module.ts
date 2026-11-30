import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FakePlacesProvider } from './fake-places.provider';
import { GeocodingService } from './geocoding.service';
import { GoogleApiClient } from './google-api.client';
import { GooglePlacesProvider } from './google-places.provider';
import { GoogleQuotaService } from './google-quota.service';
import { HotelAutocompleteService } from './hotel-autocomplete.service';
import { readPlacesConfig } from './places.config';
import { PlacesController } from './places.controller';
import { PlacesProvider } from './places.provider';

@Module({
  controllers: [PlacesController],
  providers: [
    // One shared counter and one HTTP client for every Google call.
    GoogleQuotaService,
    GoogleApiClient,
    GeocodingService,
    HotelAutocompleteService,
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
  exports: [PlacesProvider, GeocodingService, HotelAutocompleteService],
})
export class PlacesModule {}
