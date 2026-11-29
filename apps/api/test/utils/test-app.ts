import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { App } from 'supertest/types';
import { GeocodingService, type GeocodeResult } from '../../src/places/geocoding.service';

export const TEST_JWT_SECRET = 'test-jwt-secret-not-for-production';

/** Coordinates the fake geocoder returns by default (central Rome). */
export const FAKE_GEOCODE_RESULT: GeocodeResult = {
  lat: 41.9028,
  lng: 12.4964,
  formattedAddress: 'Fake Address, Rome, Italy',
};

type FakeGeocodeMode = 'result' | 'null' | 'throw';

/**
 * Stand-in for GeocodingService that never touches the network.
 * Records every query; switch behaviour per test with returnNull()/throwError().
 * Call reset() between tests (createTestApp's callers do this in beforeEach/afterEach).
 */
export class FakeGeocodingService {
  readonly calls: string[] = [];
  private mode: FakeGeocodeMode = 'result';

  geocode(query: string): Promise<GeocodeResult | null> {
    this.calls.push(query);
    if (this.mode === 'throw') return Promise.reject(new Error('fake geocode failure'));
    if (this.mode === 'null') return Promise.resolve(null);
    return Promise.resolve({ ...FAKE_GEOCODE_RESULT });
  }

  returnNull(): void {
    this.mode = 'null';
  }

  throwError(): void {
    this.mode = 'throw';
  }

  reset(): void {
    this.mode = 'result';
    this.calls.length = 0;
  }
}

export interface TestApp {
  app: INestApplication<App>;
  geocoding: FakeGeocodingService;
  close: () => Promise<void>;
}

/**
 * Boots the full AppModule against an in-memory MongoDB, so tests never touch
 * the real Atlas database or the real secrets. Env vars are set *before*
 * AppModule is imported, because ConfigModule reads env at import time and
 * process.env values take precedence over the root .env file.
 */
export async function createTestApp(): Promise<TestApp> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  // Tests never call Google, whatever the local .env says.
  process.env.PLACES_PROVIDER = 'fake';

  const geocoding = new FakeGeocodingService();

  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GeocodingService)
    .useValue(geocoding)
    .compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  await app.init();

  return {
    app,
    geocoding,
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}
