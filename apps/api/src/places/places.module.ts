import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FakePlacesProvider } from './fake-places.provider';
import { GeocodingService } from './geocoding.service';
import { GoogleApiClient } from './google-api.client';
import { GooglePlacesProvider } from './google-places.provider';
import { GoogleQuotaService } from './google-quota.service';
import { HotelAutocompleteService } from './hotel-autocomplete.service';
import {
  FakePlaceDetailsSource,
  GooglePlaceDetailsSource,
  PlaceDetailsService,
  PlaceDetailsSource,
} from './place-details.service';
import { readPlacesConfig } from './places.config';
import { PlacesController } from './places.controller';
import { PlacesProvider } from './places.provider';
import {
  DestinationSearchSource,
  FakeDestinationSearchSource,
  GoogleDestinationSearchSource,
} from './destination-search.source';
import { DestinationSearchService } from './destination-search.service';
import { DestinationsSearchController } from './destinations-search.controller';

@Module({
  controllers: [PlacesController, DestinationsSearchController],
  providers: [
    // One shared counter and one HTTP client for every Google call.
    GoogleQuotaService,
    GoogleApiClient,
    GeocodingService,
    HotelAutocompleteService,
    // The trip form's city search (fake sample cities with PLACES_PROVIDER=fake).
    {
      provide: DestinationSearchSource,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): DestinationSearchSource =>
        readPlacesConfig(config).provider === 'google'
          ? new GoogleDestinationSearchSource(google, config)
          : new FakeDestinationSearchSource(),
    },
    DestinationSearchService,
    // Callers inject PlacesProvider; PLACES_PROVIDER (default 'fake') decides which one they get.
    {
      provide: PlacesProvider,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): PlacesProvider =>
        readPlacesConfig(config).provider === 'google'
          ? new GooglePlacesProvider(google, config)
          : new FakePlacesProvider(),
    },
    // Details and photos of one place on demand (fake sample data with PLACES_PROVIDER=fake).
    {
      provide: PlaceDetailsSource,
      inject: [ConfigService, GoogleApiClient],
      useFactory: (config: ConfigService, google: GoogleApiClient): PlaceDetailsSource =>
        readPlacesConfig(config).provider === 'google'
          ? new GooglePlaceDetailsSource(google, config)
          : new FakePlaceDetailsSource(),
    },
    PlaceDetailsService,
  ],
  exports: [
    PlacesProvider,
    GeocodingService,
    HotelAutocompleteService,
    PlaceDetailsService,
    // For the schedule's place lookup (same quota and key handling).
    GoogleApiClient,
  ],
})
export class PlacesModule {}
