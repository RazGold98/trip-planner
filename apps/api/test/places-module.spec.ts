import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import {
  DestinationSearchSource,
  FakeDestinationSearchSource,
  GoogleDestinationSearchSource,
} from '../src/places/destination-search.source';
import { FakePlacesProvider } from '../src/places/fake-places.provider';
import { GeocodingService } from '../src/places/geocoding.service';
import { GooglePlacesProvider } from '../src/places/google-places.provider';
import { HotelAutocompleteService } from '../src/places/hotel-autocomplete.service';
import { PlacesModule } from '../src/places/places.module';
import { PlacesProvider } from '../src/places/places.provider';
import { TEST_GOOGLE_KEY } from './utils/google-test-helpers';

const resolve = async (values: Record<string, string>) => {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => values] }),
      // The destination search controller's per-user rate limit (AppModule sets it up).
      ThrottlerModule.forRoot([{ name: 'destinationSearch', ttl: 60_000, limit: 40 }]),
      PlacesModule,
    ],
  }).compile();
  return moduleRef;
};

describe('PlacesModule provider selection (unit)', () => {
  it('uses the fake destination search by default and Google with PLACES_PROVIDER=google', async () => {
    expect((await resolve({})).get(DestinationSearchSource)).toBeInstanceOf(
      FakeDestinationSearchSource,
    );
    const google = await resolve({
      PLACES_PROVIDER: 'google',
      GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    });
    expect(google.get(DestinationSearchSource)).toBeInstanceOf(GoogleDestinationSearchSource);
  });

  it('uses the fake provider by default', async () => {
    const moduleRef = await resolve({});
    expect(moduleRef.get(PlacesProvider)).toBeInstanceOf(FakePlacesProvider);
  });

  it('uses the Google provider when PLACES_PROVIDER=google', async () => {
    const moduleRef = await resolve({
      PLACES_PROVIDER: 'google',
      GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    });
    expect(moduleRef.get(PlacesProvider)).toBeInstanceOf(GooglePlacesProvider);
  });

  it('exports GeocodingService', async () => {
    const moduleRef = await resolve({});
    expect(moduleRef.get(GeocodingService)).toBeInstanceOf(GeocodingService);
  });

  it('exports HotelAutocompleteService', async () => {
    const moduleRef = await resolve({});
    expect(moduleRef.get(HotelAutocompleteService)).toBeInstanceOf(HotelAutocompleteService);
  });
});
