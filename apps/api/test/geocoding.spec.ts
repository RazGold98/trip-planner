import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { GEOCODE_URL, GeocodingService } from '../src/places/geocoding.service';
import { GOOGLE_UPSTREAM_ERROR_MESSAGE, GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const build = (env: Record<string, string> = {}) => {
  const config = stubConfig({ GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY, ...env });
  const quota = new GoogleQuotaService(config);
  return { geocoding: new GeocodingService(new GoogleApiClient(config, quota)), quota };
};

const okResponse = () =>
  jsonResponse({
    status: 'OK',
    results: [
      {
        formatted_address: 'Old Town Square, Prague, Czechia',
        geometry: { location: { lat: 50.0875, lng: 14.4213 } },
      },
      { formatted_address: 'Second match', geometry: { location: { lat: 1, lng: 2 } } },
    ],
  });

describe('GeocodingService (unit, mocked fetch)', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GETs the Geocoding API with the address and key, and returns the first result', async () => {
    const fetchSpy = mockFetch(okResponse());
    const result = await build().geocoding.geocode('  Old Town Square, Prague ');

    expect(result).toEqual({
      lat: 50.0875,
      lng: 14.4213,
      formattedAddress: 'Old Town Square, Prague, Czechia',
    });
    const { url, init } = fetchCall(fetchSpy);
    expect(`${url.origin}${url.pathname}`).toBe(GEOCODE_URL);
    expect(url.searchParams.get('address')).toBe('Old Town Square, Prague');
    expect(url.searchParams.get('key')).toBe(TEST_GOOGLE_KEY);
    expect(init.method).toBe('GET');
  });

  it("sends language 'en' by default", async () => {
    const fetchSpy = mockFetch(okResponse());
    await build().geocoding.geocode('Prague');
    expect(fetchCall(fetchSpy).url.searchParams.get('language')).toBe('en');
  });

  it('sends the given languageCode as language', async () => {
    const fetchSpy = mockFetch(okResponse());
    await build().geocoding.geocode('Prague', { languageCode: 'he' });
    expect(fetchCall(fetchSpy).url.searchParams.get('language')).toBe('he');
  });

  it('returns null on ZERO_RESULTS', async () => {
    mockFetch(jsonResponse({ status: 'ZERO_RESULTS', results: [] }));
    await expect(build().geocoding.geocode('nowhere at all')).resolves.toBeNull();
  });

  it('returns null for a blank query without calling Google', async () => {
    const fetchSpy = mockFetch();
    await expect(build().geocoding.geocode('   ')).resolves.toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(['REQUEST_DENIED', 'OVER_QUERY_LIMIT', 'INVALID_REQUEST', 'UNKNOWN_ERROR'])(
    'turns status %s into a 502 without leaking error_message or the key',
    async (status) => {
      mockFetch(jsonResponse({ status, error_message: `bad key ${TEST_GOOGLE_KEY}` }));
      const err = await build()
        .geocoding.geocode('Prague')
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadGatewayException);
      const response = JSON.stringify((err as BadGatewayException).getResponse());
      expect(response).toContain(GOOGLE_UPSTREAM_ERROR_MESSAGE);
      expect(response).not.toContain(TEST_GOOGLE_KEY);
      const logged = JSON.stringify(logSpy.mock.calls);
      expect(logged).toContain(status);
      expect(logged).not.toContain(TEST_GOOGLE_KEY);
      expect(logged).not.toContain('bad key');
    },
  );

  it('turns a non-200 into a 502', async () => {
    mockFetch(jsonResponse({ error: 'x' }, 500));
    await expect(build().geocoding.geocode('Prague')).rejects.toBeInstanceOf(BadGatewayException);
  });

  it('returns 503 when the key is missing', async () => {
    const fetchSpy = mockFetch();
    const config = stubConfig({});
    const geocoding = new GeocodingService(
      new GoogleApiClient(config, new GoogleQuotaService(config)),
    );
    await expect(geocoding.geocode('Prague')).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('counts against the daily cap', async () => {
    mockFetch(okResponse());
    const { geocoding, quota } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    await geocoding.geocode('Prague');
    expect(quota.used).toBe(1);
    await expect(geocoding.geocode('Prague')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
