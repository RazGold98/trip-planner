import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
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
      PlacesModule,
    ],
  }).compile();
  return moduleRef;
};

describe('PlacesModule provider selection (unit)', () => {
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
