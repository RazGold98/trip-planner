import { Logger } from '@nestjs/common';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  GooglePlaceHoursSource,
  HOURS_FIELD_MASK,
  NO_HOURS_MESSAGE,
  PlaceHoursService,
} from '../src/places/place-hours.service';
import { DEFAULT_GOOGLE_HOURS_MAX_REQUESTS_PER_DAY } from '../src/places/places.config';
import { validateEnv } from '../src/config/env.validation';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const HOURS = {
  id: 'ChIJ1',
  regularOpeningHours: {
    weekdayDescriptions: ['יום ראשון: 9:00–18:00', 'יום שני: 9:00–18:00'],
    periods: [
      { open: { day: 0, hour: 9, minute: 0 }, close: { day: 0, hour: 18, minute: 0 } },
      { open: { day: 1, hour: 9 }, close: { day: 1, hour: 18, minute: 0 } },
      { open: { day: 9, hour: 9, minute: 0 } },
    ],
  },
  utcOffsetMinutes: 60,
};

function build(env: Record<string, string> = {}) {
  const config = stubConfig({
    PLACES_PROVIDER: 'google',
    GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    ...env,
  });
  const quota = new GoogleQuotaService(config);
  const source = new GooglePlaceHoursSource(new GoogleApiClient(config, quota), config);
  return { source, quota, service: new PlaceHoursService(source) };
}

describe('PlaceHoursService with Google (unit, mocked fetch)', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('fetches one place with the hours field mask and returns clean hours', async () => {
    const spy = mockFetch(jsonResponse(HOURS));
    const { service, quota } = build();
    const result = await service.getHours('ChIJ1');

    const { url, init } = fetchCall(spy);
    expect(url.pathname).toBe('/v1/places/ChIJ1');
    expect(url.searchParams.get('languageCode')).toBe('he');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(HOURS_FIELD_MASK);
    expect(HOURS_FIELD_MASK).toBe('id,regularOpeningHours,utcOffsetMinutes');
    expect(result).toEqual({
      placeId: 'ChIJ1',
      available: true,
      weekdayDescriptions: HOURS.regularOpeningHours.weekdayDescriptions,
      periods: [
        { open: { day: 0, hour: 9, minute: 0 }, close: { day: 0, hour: 18, minute: 0 } },
        { open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } },
      ],
      utcOffsetMinutes: 60,
    });
    expect(quota.used).toBe(1);
  });

  it('answers a repeated lookup from the 10-minute memory cache (no second Google call)', async () => {
    const spy = mockFetch(jsonResponse(HOURS));
    const { service } = build();
    await service.getHours('ChIJ1');
    await expect(service.getHours('ChIJ1')).resolves.toMatchObject({ available: true });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('stops at GOOGLE_HOURS_MAX_REQUESTS_PER_DAY with a clear answer and no request', async () => {
    const spy = mockFetch(jsonResponse(HOURS));
    const { service } = build({ GOOGLE_HOURS_MAX_REQUESTS_PER_DAY: '1' });
    await service.getHours('ChIJ1');
    await expect(service.getHours('ChIJ2')).resolves.toEqual({
      placeId: 'ChIJ2',
      available: false,
      reason: 'DAILY_LIMIT',
      message: NO_HOURS_MESSAGE,
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(NO_HOURS_MESSAGE).toBe('אין שעות פתיחה זמינות');
  });

  it('also stops when the shared Google cap is used up', async () => {
    const spy = mockFetch(jsonResponse(HOURS));
    const { service, quota } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    quota.consume();
    await expect(service.getHours('ChIJ1')).resolves.toMatchObject({ reason: 'DAILY_LIMIT' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('says "no hours" for a place without hours, and on an upstream error (not cached)', async () => {
    mockFetch(jsonResponse({ id: 'ChIJ1' }), jsonResponse({}, 500), jsonResponse(HOURS));
    const { service } = build();
    await expect(service.getHours('ChIJ1')).resolves.toMatchObject({
      available: false,
      reason: 'NOT_AVAILABLE',
    });
    await expect(service.getHours('ChIJ9')).resolves.toMatchObject({ reason: 'NOT_AVAILABLE' });
    // The failed lookup was not cached: it is asked again.
    await expect(service.getHours('ChIJ9')).resolves.toMatchObject({ available: true });
  });

  it('defaults the hours cap to 30 and validates the env value', () => {
    expect(DEFAULT_GOOGLE_HOURS_MAX_REQUESTS_PER_DAY).toBe(30);
    const base = { MONGODB_URI: 'm', JWT_SECRET: 'x' };
    expect(() => validateEnv({ ...base, GOOGLE_HOURS_MAX_REQUESTS_PER_DAY: '5' })).not.toThrow();
    expect(() => validateEnv({ ...base, GOOGLE_HOURS_MAX_REQUESTS_PER_DAY: '0' })).toThrow(
      /GOOGLE_HOURS_MAX_REQUESTS_PER_DAY/,
    );
  });
});
