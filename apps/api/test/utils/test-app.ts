import { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import type { Connection } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { App } from 'supertest/types';
import { configureApp } from '../../src/app.setup';
import {
  type DestinationImage,
  DestinationImageSource,
} from '../../src/destinations/destination-image.types';
import { FakeLlmProvider } from '../../src/llm/fake-llm.provider';
import { LlmProvider } from '../../src/llm/llm.provider';
import { GeocodingService, type GeocodeResult } from '../../src/places/geocoding.service';
import {
  HotelAutocompleteService,
  type HotelDetails,
  type HotelSuggestion,
  type LatLng,
} from '../../src/places/hotel-autocomplete.service';
import { FakeTelegramClient } from '../../src/telegram/fake-telegram.client';
import { TelegramClient } from '../../src/telegram/telegram.client';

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

/** Suggestions the fake hotel search returns for any input. */
export const FAKE_HOTEL_SUGGESTIONS: HotelSuggestion[] = [
  { placeId: 'fake_hotel_1', name: 'Fake Grand Hotel', address: 'Via Roma 1, Rome, Italy' },
  { placeId: 'fake_hotel_2', name: 'Fake Hostel', address: 'Via Milano 2, Rome, Italy' },
];

/** Coordinates the fake hotel service returns for any place id (central Rome). */
export const FAKE_HOTEL_LOCATION: LatLng = { lat: 41.8986, lng: 12.4769 };

/**
 * Stand-in for HotelAutocompleteService that never touches the network.
 * Records calls; returnNull() makes details/location lookups find nothing.
 */
export class FakeHotelAutocompleteService {
  readonly autocompleteCalls: {
    input: string;
    sessionToken: string;
    languageCode?: string;
    near?: LatLng;
  }[] = [];
  readonly detailsCalls: { placeId: string; sessionToken: string; languageCode?: string }[] = [];
  readonly locationCalls: string[] = [];
  private found = true;

  autocompleteHotels(
    input: string,
    sessionToken: string,
    languageCode?: string,
    near?: LatLng,
  ): Promise<HotelSuggestion[]> {
    this.autocompleteCalls.push({ input, sessionToken, languageCode, ...(near ? { near } : {}) });
    return Promise.resolve(FAKE_HOTEL_SUGGESTIONS.map((s) => ({ ...s })));
  }

  getHotelDetails(
    placeId: string,
    sessionToken: string,
    languageCode?: string,
  ): Promise<HotelDetails | null> {
    this.detailsCalls.push({ placeId, sessionToken, languageCode });
    if (!this.found) return Promise.resolve(null);
    return Promise.resolve({
      placeId,
      address: 'Fake Address, Rome, Italy',
      ...FAKE_HOTEL_LOCATION,
    });
  }

  getHotelLocation(placeId: string): Promise<LatLng | null> {
    this.locationCalls.push(placeId);
    return Promise.resolve(this.found ? { ...FAKE_HOTEL_LOCATION } : null);
  }

  returnNull(): void {
    this.found = false;
  }

  reset(): void {
    this.found = true;
    this.autocompleteCalls.length = 0;
    this.detailsCalls.length = 0;
    this.locationCalls.length = 0;
  }
}

/** Destination photos without the network: answers from `images`, counts calls. */
export class FakeDestinationImageSource extends DestinationImageSource {
  readonly calls: { city: string; country?: string }[] = [];
  /** Keyed by lower-case city. Missing = no photo. */
  images = new Map<string, DestinationImage>();
  error: Error | undefined;

  async find(city: string, country: string | undefined): Promise<DestinationImage | null> {
    this.calls.push({ city, country });
    // Let concurrent callers pile up before answering (tests the shared lookup).
    await new Promise((resolve) => setTimeout(resolve, 5));
    if (this.error) throw this.error;
    return this.images.get(city.toLowerCase()) ?? null;
  }

  /** findByCoordinates calls, and its answer (keyed by "lat,lng" rounded to 2 decimals). */
  readonly coordinateCalls: { lat: number; lng: number }[] = [];
  coordinateImages = new Map<string, DestinationImage>();
  /** findCountry calls, and its answer (keyed by lower-case country). */
  readonly countryCalls: string[] = [];
  countryImages = new Map<string, DestinationImage>();

  async findByCoordinates(lat: number, lng: number): Promise<DestinationImage | null> {
    this.coordinateCalls.push({ lat, lng });
    return this.coordinateImages.get(`${lat.toFixed(2)},${lng.toFixed(2)}`) ?? null;
  }

  async findCountry(country: string): Promise<DestinationImage | null> {
    this.countryCalls.push(country);
    return this.countryImages.get(country.toLowerCase()) ?? null;
  }

  reset(): void {
    this.calls.length = 0;
    this.images.clear();
    this.error = undefined;
    this.coordinateCalls.length = 0;
    this.coordinateImages.clear();
    this.countryCalls.length = 0;
    this.countryImages.clear();
  }
}

export interface TestApp {
  app: INestApplication<App>;
  geocoding: FakeGeocodingService;
  hotels: FakeHotelAutocompleteService;
  destinations: FakeDestinationImageSource;
  /** The fake LLM (answers search-plan prompts with a valid plan by default). */
  llm: FakeLlmProvider;
  /** The fake Telegram client (the bot is off unless the test's env turns it on). */
  telegram: FakeTelegramClient;
  close: () => Promise<void>;
}

/**
 * Boots the full AppModule against an in-memory MongoDB, so tests never touch
 * the real Atlas database or the real secrets. Env vars are set *before*
 * AppModule is imported, because ConfigModule reads env at import time and
 * process.env values take precedence over the root .env file.
 *
 * `env` overrides the test defaults below. ConfigModule keeps the env it validated
 * when the module is first imported, so use one env per test FILE (Jest loads each
 * file with a fresh module registry).
 */
export async function createTestApp(
  env: Record<string, string> = {},
  /** Keep the real HotelAutocompleteService (the test must mock global fetch). */
  options: { realHotelAutocomplete?: boolean } = {},
): Promise<TestApp> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  // Tests never call Google, whatever the local .env says.
  process.env.PLACES_PROVIDER = 'fake';
  // Nor OpenRouter: the fake LLM, and no OpenRouter settings to validate.
  process.env.LLM_PROVIDER = 'fake';
  // Nor Wikimedia: destination photos are off (tests that need them override the source).
  process.env.DESTINATION_IMAGES = 'off';
  // Timeline thumbnails are off unless a test turns them on (fake source: no photo).
  process.env.TIMELINE_PLACE_PHOTOS = 'off';
  // Server settings fixed for tests, whatever the local .env says. The rate limit is
  // high so suites with many logins are not throttled (auth-rate-limit.e2e-spec lowers it).
  process.env.ALLOW_REGISTRATION = 'true';
  process.env.AUTH_RATE_LIMIT_PER_MINUTE = '1000';
  process.env.CORS_ORIGINS = '';
  // Nor Telegram: the bot is off unless a test turns it on (and then talks to a fake).
  process.env.TELEGRAM_BOT_TOKEN = '';
  process.env.TELEGRAM_WEBHOOK_SECRET = '';
  process.env.TELEGRAM_BOT_USERNAME = '';
  process.env.TELEGRAM_DEFAULT_TIMEZONE = '';
  Object.assign(process.env, env);

  const geocoding = new FakeGeocodingService();
  const hotels = new FakeHotelAutocompleteService();
  const destinations = new FakeDestinationImageSource();
  const llm = new FakeLlmProvider();
  const telegram = new FakeTelegramClient();

  const { AppModule } = await import('../../src/app.module.js');
  let builder = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(GeocodingService)
    .useValue(geocoding);
  if (!options.realHotelAutocomplete) {
    builder = builder.overrideProvider(HotelAutocompleteService).useValue(hotels);
  }
  const moduleRef = await builder
    .overrideProvider(LlmProvider)
    .useValue(llm)
    .overrideProvider(DestinationImageSource)
    .useValue(destinations)
    .overrideProvider(TelegramClient)
    .useValue(telegram)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  // The same helmet / CORS / trust proxy setup as main.ts.
  configureApp(app);
  await app.init();
  // Mongoose builds indexes in the background; tests that rely on a unique index (e.g. the
  // search-plan cooldown) must not run before it exists.
  const connection = app.get<Connection>(getConnectionToken());
  await Promise.all(Object.values(connection.models).map((model) => model.init()));

  return {
    app: app as unknown as INestApplication<App>,
    geocoding,
    hotels,
    destinations,
    llm,
    telegram,
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}
