import { Logger } from '@nestjs/common';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import { DetailsLimitReachedError } from '../src/places/place-details.service';
import {
  GooglePlaceSearchSource,
  PLACE_SEARCH_RADIUS_METERS,
} from '../src/places/place-search.source';
import {
  fetchBodies,
  fetchCall,
  jsonResponse,
  mockFetch,
  mockFetchEach,
  stubConfig,
} from './utils/google-test-helpers';

const KEY = 'test-google-key-not-real';
const CENTER = { lat: 41.9, lng: 12.5 };

function build(env: Record<string, string> = {}) {
  const config = stubConfig({
    PLACES_PROVIDER: 'google',
    GOOGLE_MAPS_SERVER_KEY: KEY,
    ...env,
  });
  const quota = new GoogleQuotaService(config);
  return { quota, source: new GooglePlaceSearchSource(new GoogleApiClient(config, quota), config) };
}

const GOOGLE_PLACE = {
  id: 'ChIJ_da_mario',
  displayName: { text: 'Trattoria Da Mario' },
  location: { latitude: 41.901, longitude: 12.501 },
  formattedAddress: 'Via Roma 1',
  primaryType: 'italian_restaurant',
  types: ['italian_restaurant', 'restaurant'],
  businessStatus: 'OPERATIONAL',
  rating: 4.5,
};

describe('GooglePlaceSearchSource', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('one Text Search: bias circle of 25 km around the hotel, the bank fields only, key in the header', async () => {
    const spy = mockFetch(jsonResponse({ places: [GOOGLE_PLACE] }));
    const { source, quota } = build();
    const hits = await source.search('da mario', CENTER);
    expect(hits).toEqual([
      {
        id: 'ChIJ_da_mario',
        name: 'Trattoria Da Mario',
        lat: 41.901,
        lng: 12.501,
        address: 'Via Roma 1',
        primaryType: 'italian_restaurant',
        types: ['italian_restaurant', 'restaurant'],
        businessStatus: 'OPERATIONAL',
        source: 'google',
      },
    ]);
    const { url, init } = fetchCall(spy);
    expect(url.toString()).toBe('https://places.googleapis.com/v1/places:searchText');
    expect(url.searchParams.has('key')).toBe(false);
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Goog-FieldMask']).toBe(
      'places.id,places.displayName,places.location,places.formattedAddress,places.types,places.primaryType,places.businessStatus',
    );
    expect(fetchBodies(spy)[0]).toEqual({
      textQuery: 'da mario',
      pageSize: 10,
      languageCode: 'en',
      locationBias: {
        circle: { center: { latitude: 41.9, longitude: 12.5 }, radius: PLACE_SEARCH_RADIUS_METERS },
      },
    });
    // The shared daily cap counts it too.
    expect(quota.used).toBe(1);
  });

  it('asks for the rating only with GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true', async () => {
    const spy = mockFetch(jsonResponse({ places: [GOOGLE_PLACE] }));
    const { source } = build({ GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'true' });
    const [hit] = await source.search('da mario', CENTER);
    expect(hit.rating).toBe(4.5);
    const headers = fetchCall(spy).init.headers as Record<string, string>;
    expect(headers['X-Goog-FieldMask']).toContain('places.rating,places.userRatingCount');
  });

  it('stops at GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY without calling Google', async () => {
    const spy = mockFetchEach(() => jsonResponse({ places: [] }));
    const { source } = build({ GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY: '2' });
    await source.search('a b', CENTER);
    await source.search('c d', CENTER);
    await expect(source.search('e f', CENTER)).rejects.toBeInstanceOf(DetailsLimitReachedError);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('the shared daily cap (503) stops it too', async () => {
    const spy = mockFetchEach(() => jsonResponse({ places: [] }));
    const { source } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    await source.search('a b', CENTER);
    await expect(source.search('c d', CENTER)).rejects.toMatchObject({ status: 503 });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('reads odd answers leniently', async () => {
    mockFetch(jsonResponse({ places: [{ id: 5, displayName: {}, types: 'x' }] }));
    const { source } = build();
    expect(await source.search('x y', CENTER)).toEqual([
      expect.objectContaining({ id: undefined, name: undefined, types: [], source: 'google' }),
    ]);
  });
});
