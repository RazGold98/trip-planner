import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { GOOGLE_UPSTREAM_ERROR_MESSAGE, GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  AUTOCOMPLETE_URL,
  HOTEL_DETAILS_FIELD_MASK,
  HOTEL_LOCATION_FIELD_MASK,
  HOTEL_PRIMARY_TYPES,
  HotelAutocompleteService,
  PLACE_DETAILS_URL,
} from '../src/places/hotel-autocomplete.service';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';

const build = (env: Record<string, string> = {}) => {
  const config = stubConfig({ GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY, ...env });
  const quota = new GoogleQuotaService(config);
  return { hotels: new HotelAutocompleteService(new GoogleApiClient(config, quota)), quota };
};

const prediction = (placeId: string, main: string, secondary?: string) => ({
  placePrediction: {
    placeId,
    place: `places/${placeId}`,
    text: { text: secondary ? `${main}, ${secondary}` : main },
    structuredFormat: {
      mainText: { text: main },
      ...(secondary === undefined ? {} : { secondaryText: { text: secondary } }),
    },
    types: ['hotel', 'lodging'],
  },
});

const detailsResponse = () =>
  jsonResponse({
    id: 'ChIJabc',
    formattedAddress: 'Via Nazionale 22, 00184 Roma RM, Italy',
    location: { latitude: 41.9009, longitude: 12.4946 },
  });

describe('HotelAutocompleteService (unit, mocked fetch)', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('autocompleteHotels', () => {
    it('POSTs Autocomplete (New) with input, session token, lodging types and language', async () => {
      const fetchSpy = mockFetch(jsonResponse({ suggestions: [] }));
      await build().hotels.autocompleteHotels('Hotel Arte', SESSION, 'he');

      const { url, init } = fetchCall(fetchSpy);
      expect(url.toString()).toBe(AUTOCOMPLETE_URL);
      expect(url.searchParams.has('key')).toBe(false);
      expect(init.method).toBe('POST');
      const headers = init.headers as Record<string, string>;
      expect(headers['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
      expect(headers['Content-Type']).toBe('application/json');
      expect(headers['X-Goog-FieldMask']).not.toContain(' ');
      expect(JSON.parse(init.body as string)).toEqual({
        input: 'Hotel Arte',
        sessionToken: SESSION,
        includedPrimaryTypes: HOTEL_PRIMARY_TYPES,
        languageCode: 'he',
      });
    });

    it("uses languageCode 'en' by default and at most 5 lodging types", async () => {
      const fetchSpy = mockFetch(jsonResponse({ suggestions: [] }));
      await build().hotels.autocompleteHotels('Hotel Arte', SESSION);

      const body = JSON.parse(fetchCall(fetchSpy).init.body as string);
      expect(body.languageCode).toBe('en');
      expect(body.includedPrimaryTypes).toContain('lodging');
      expect(body.includedPrimaryTypes.length).toBeLessThanOrEqual(5);
    });

    it('maps main text to name and secondary text to address', async () => {
      mockFetch(
        jsonResponse({
          suggestions: [
            prediction('ChIJ1', 'Hotel Artemide', 'Via Nazionale, Rome, Italy'),
            prediction('ChIJ2', 'Hotel Arte', 'Florence, Italy'),
          ],
        }),
      );
      await expect(build().hotels.autocompleteHotels('Hotel Arte', SESSION)).resolves.toEqual([
        { placeId: 'ChIJ1', name: 'Hotel Artemide', address: 'Via Nazionale, Rome, Italy' },
        { placeId: 'ChIJ2', name: 'Hotel Arte', address: 'Florence, Italy' },
      ]);
    });

    it('uses an empty address when secondaryText is missing, and skips query predictions', async () => {
      mockFetch(
        jsonResponse({
          suggestions: [
            prediction('ChIJ1', 'Hotel Without Address'),
            { queryPrediction: { text: { text: 'hotels in rome' } } },
          ],
        }),
      );
      await expect(build().hotels.autocompleteHotels('Hotel', SESSION)).resolves.toEqual([
        { placeId: 'ChIJ1', name: 'Hotel Without Address', address: '' },
      ]);
    });

    it('returns at most 5 suggestions', async () => {
      const many = Array.from({ length: 7 }, (_, i) => prediction(`ChIJ${i}`, `Hotel ${i}`, 'X'));
      mockFetch(jsonResponse({ suggestions: many }));
      const result = await build().hotels.autocompleteHotels('Hotel', SESSION);
      expect(result).toHaveLength(5);
    });

    it('returns an empty array when Google sends no suggestions', async () => {
      mockFetch(jsonResponse({}));
      await expect(build().hotels.autocompleteHotels('zzzzz', SESSION)).resolves.toEqual([]);
    });

    it('turns an upstream error into a 502 without leaking the body or the key', async () => {
      mockFetch(jsonResponse({ error: { message: `bad key ${TEST_GOOGLE_KEY}` } }, 400));
      const err = await build()
        .hotels.autocompleteHotels('Hotel', SESSION)
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(BadGatewayException);
      const response = JSON.stringify((err as BadGatewayException).getResponse());
      expect(response).toContain(GOOGLE_UPSTREAM_ERROR_MESSAGE);
      expect(response).not.toContain(TEST_GOOGLE_KEY);
      expect(JSON.stringify(logSpy.mock.calls)).not.toContain(TEST_GOOGLE_KEY);
    });

    it('counts against the daily cap', async () => {
      mockFetch(jsonResponse({ suggestions: [] }));
      const { hotels, quota } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
      await hotels.autocompleteHotels('Hotel', SESSION);
      expect(quota.used).toBe(1);
      await expect(hotels.autocompleteHotels('Hotel', SESSION)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('getHotelDetails', () => {
    it('GETs Place Details (New) with the Essentials field mask, session token and language', async () => {
      const fetchSpy = mockFetch(detailsResponse());
      await build().hotels.getHotelDetails('ChIJabc', SESSION, 'he');

      const { url, init } = fetchCall(fetchSpy);
      expect(`${url.origin}${url.pathname}`).toBe(`${PLACE_DETAILS_URL}/ChIJabc`);
      expect(url.searchParams.get('sessionToken')).toBe(SESSION);
      expect(url.searchParams.get('languageCode')).toBe('he');
      expect(url.searchParams.has('key')).toBe(false);
      expect(init.method).toBe('GET');
      const headers = init.headers as Record<string, string>;
      expect(headers['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
      expect(headers['X-Goog-FieldMask']).toBe(HOTEL_DETAILS_FIELD_MASK);
      // displayName is a Pro field: it must never be requested.
      expect(HOTEL_DETAILS_FIELD_MASK).toBe('id,formattedAddress,location');
    });

    it("uses languageCode 'en' by default", async () => {
      const fetchSpy = mockFetch(detailsResponse());
      await build().hotels.getHotelDetails('ChIJabc', SESSION);
      expect(fetchCall(fetchSpy).url.searchParams.get('languageCode')).toBe('en');
    });

    it('maps the response to { placeId, address, lat, lng }', async () => {
      mockFetch(detailsResponse());
      await expect(build().hotels.getHotelDetails('ChIJabc', SESSION)).resolves.toEqual({
        placeId: 'ChIJabc',
        address: 'Via Nazionale 22, 00184 Roma RM, Italy',
        lat: 41.9009,
        lng: 12.4946,
      });
    });

    it('returns null when the response has no location', async () => {
      mockFetch(jsonResponse({ id: 'ChIJabc', formattedAddress: 'Somewhere' }));
      await expect(build().hotels.getHotelDetails('ChIJabc', SESSION)).resolves.toBeNull();
    });

    it('turns an upstream error into a 502', async () => {
      mockFetch(jsonResponse({ error: { status: 'NOT_FOUND' } }, 404));
      await expect(build().hotels.getHotelDetails('ChIJabc', SESSION)).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('counts against the daily cap', async () => {
      mockFetch(detailsResponse());
      const { hotels, quota } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
      await hotels.getHotelDetails('ChIJabc', SESSION);
      expect(quota.used).toBe(1);
      await expect(hotels.getHotelDetails('ChIJabc', SESSION)).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });

  describe('getHotelLocation', () => {
    it('asks only for id,location without a session token, and returns the coordinates', async () => {
      const fetchSpy = mockFetch(detailsResponse());
      await expect(build().hotels.getHotelLocation('ChIJabc')).resolves.toEqual({
        lat: 41.9009,
        lng: 12.4946,
      });

      const { url, init } = fetchCall(fetchSpy);
      expect(`${url.origin}${url.pathname}`).toBe(`${PLACE_DETAILS_URL}/ChIJabc`);
      expect(url.searchParams.has('sessionToken')).toBe(false);
      expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
        HOTEL_LOCATION_FIELD_MASK,
      );
      expect(HOTEL_LOCATION_FIELD_MASK).toBe('id,location');
    });
  });
});
