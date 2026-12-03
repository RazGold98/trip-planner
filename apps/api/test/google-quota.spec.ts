import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { GeocodingService } from '../src/places/geocoding.service';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GooglePlacesProvider } from '../src/places/google-places.provider';
import { GoogleQuotaService, QUOTA_REACHED_MESSAGE } from '../src/places/google-quota.service';
import { DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY } from '../src/places/places.config';
import { jsonResponse, mockFetch, stubConfig, TEST_GOOGLE_KEY } from './utils/google-test-helpers';

const quotaWith = (max?: string) =>
  new GoogleQuotaService(stubConfig({ GOOGLE_MAX_REQUESTS_PER_DAY: max }));

describe('GoogleQuotaService (unit)', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('defaults to 150 per day', () => {
    expect(quotaWith(undefined).limit).toBe(DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY);
    expect(DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY).toBe(150);
  });

  it('allows exactly the cap, then throws 503 "Places quota reached for today"', () => {
    const quota = quotaWith('3');
    quota.consume();
    quota.consume();
    quota.consume();
    expect(quota.used).toBe(3);

    let err: unknown;
    try {
      quota.consume();
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ServiceUnavailableException);
    expect((err as ServiceUnavailableException).getStatus()).toBe(503);
    expect((err as ServiceUnavailableException).message).toBe(QUOTA_REACHED_MESSAGE);
    expect(QUOTA_REACHED_MESSAGE).toBe('Places quota reached for today');
    expect(quota.used).toBe(3);
  });

  it('resets at midnight UTC', () => {
    jest.useFakeTimers({ now: new Date('2026-11-29T23:59:58.000Z') });
    const quota = quotaWith('1');
    quota.consume();
    expect(() => quota.consume()).toThrow(QUOTA_REACHED_MESSAGE);

    jest.setSystemTime(new Date('2026-11-29T23:59:59.999Z'));
    expect(() => quota.consume()).toThrow(QUOTA_REACHED_MESSAGE);

    jest.setSystemTime(new Date('2026-11-30T00:00:00.000Z'));
    expect(quota.used).toBe(0);
    expect(() => quota.consume()).not.toThrow();
  });

  it('is shared by Places and Geocoding', async () => {
    const config = stubConfig({
      GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
      GOOGLE_MAX_REQUESTS_PER_DAY: '2',
    });
    const quota = new GoogleQuotaService(config);
    const client = new GoogleApiClient(config, quota);
    const places = new GooglePlacesProvider(client, config);
    const geocoding = new GeocodingService(client);
    // A different radius each time, so the in-memory cache never answers.
    const search = (radiusMeters: number) =>
      places.searchNearby({
        lat: 0,
        lng: 0,
        radiusMeters,
        interests: ['museums'],
        limit: 5,
      });

    const fetchSpy = mockFetch(
      jsonResponse({ places: [] }),
      jsonResponse({ status: 'ZERO_RESULTS', results: [] }),
    );
    await search(1000);
    await geocoding.geocode('Prague');

    await expect(search(2000)).rejects.toThrow(QUOTA_REACHED_MESSAGE);
    await expect(geocoding.geocode('Prague')).rejects.toThrow(QUOTA_REACHED_MESSAGE);
    // Blocked calls never reach the network.
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('counts failed upstream requests too', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const config = stubConfig({ GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY });
    const quota = new GoogleQuotaService(config);
    mockFetch(jsonResponse({}, 500));
    await new GeocodingService(new GoogleApiClient(config, quota))
      .geocode('Prague')
      .catch(() => undefined);
    expect(quota.used).toBe(1);
  });
});
