import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { GoogleApiClient } from '../src/places/google-api.client';
import {
  BASIC_FIELD_MASK,
  GooglePlacesProvider,
  PLAN_SEARCH_BIAS_METERS,
  SEARCH_TEXT_URL,
} from '../src/places/google-places.provider';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import type { SearchTextParams } from '../src/places/place.types';
import {
  fetchBodies,
  fetchCall,
  jsonResponse,
  mockFetch,
  mockFetchEach,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const CENTER = { lat: 41.9, lng: 12.5 };

/** A Google place `north` meters north of CENTER. */
function gp(id: string, name: string, primaryType: string, north = 100) {
  return {
    id,
    displayName: { text: name },
    location: { latitude: CENTER.lat + north / 111_320, longitude: CENTER.lng },
    formattedAddress: `${name} street 1`,
    types: [primaryType],
    primaryType,
    businessStatus: 'OPERATIONAL',
  };
}

function build(env: Record<string, string> = {}) {
  const config = stubConfig({
    PLACES_PROVIDER: 'google',
    GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    ...env,
  });
  const quota = new GoogleQuotaService(config);
  return { quota, provider: new GooglePlacesProvider(new GoogleApiClient(config, quota), config) };
}

const params = (overrides: Partial<SearchTextParams> = {}): SearchTextParams => ({
  ...CENTER,
  radiusMeters: 3000,
  queries: [{ interest: 'museums', query: 'modern art museum Rome' }],
  interests: ['museums', 'nightlife'],
  ...overrides,
});

describe('GooglePlacesProvider.searchText (unit, mocked Google)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('POSTs places:searchText with the text query, a location bias and the basic field mask', async () => {
    const spy = mockFetch(jsonResponse({ places: [gp('g1', 'MAXXI', 'museum')] }));
    const { provider, quota } = build();
    const places = await provider.searchText(params());

    const { url, init } = fetchCall(spy);
    expect(url.toString()).toBe(SEARCH_TEXT_URL);
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Goog-FieldMask']).toBe(BASIC_FIELD_MASK);
    expect(headers['X-Goog-FieldMask']).not.toMatch(/rating|OpeningHours/i);
    expect(fetchBodies(spy)[0]).toEqual({
      textQuery: 'modern art museum Rome',
      pageSize: 20,
      languageCode: 'en',
      locationBias: {
        circle: { center: { latitude: 41.9, longitude: 12.5 }, radius: PLAN_SEARCH_BIAS_METERS },
      },
    });
    expect(places).toEqual([
      expect.objectContaining({ id: 'g1', name: 'MAXXI', category: 'museums', source: 'google' }),
    ]);
    expect(quota.used).toBe(1);
  });

  it('adds rating fields only with GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true', async () => {
    const spy = mockFetch(jsonResponse({ places: [] }));
    await build({ GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'true' }).provider.searchText(params());
    expect((fetchCall(spy).init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      `${BASIC_FIELD_MASK},places.rating,places.userRatingCount`,
    );
  });

  it("maps each result to the matching interest chip (the query's first), drops places matching none", async () => {
    mockFetchEach(() =>
      jsonResponse({
        places: [
          gp('club', 'Club', 'night_club'),
          gp('bar', 'Jazz Bar', 'bar'),
          gp('hotel', 'Some Hotel', 'hotel'),
          gp('museum', 'Museum', 'museum'),
        ],
      }),
    );
    const places = await build().provider.searchText(
      params({
        queries: [{ interest: 'nightlife', query: 'late night Trastevere' }],
        interests: ['museums', 'nightlife', 'bars_and_cocktails'],
      }),
    );
    const byId = new Map(places.map((p) => [p.id, p.category]));
    expect(byId.get('club')).toBe('nightlife');
    expect(byId.get('bar')).toBe('bars_and_cocktails');
    expect(byId.get('museum')).toBe('museums');
    expect(byId.has('hotel')).toBe(false);
  });

  it('one request per query, merged by id, sorted by distance and filtered by radius', async () => {
    const spy = mockFetchEach((init) => {
      const body = JSON.parse(String(init.body));
      return jsonResponse({
        places:
          body.textQuery === 'a'
            ? [gp('m1', 'Museum One', 'museum', 900), gp('far', 'Far Museum', 'museum', 9000)]
            : [gp('m1', 'Museum One', 'museum', 900), gp('m2', 'Museum Two', 'museum', 200)],
      });
    });
    const places = await build().provider.searchText(
      params({
        queries: [
          { interest: 'museums', query: 'a' },
          { interest: 'museums', query: 'b' },
        ],
      }),
    );
    expect(spy).toHaveBeenCalledTimes(2);
    expect(places.map((p) => p.id)).toEqual(['m2', 'm1']);
  });

  it('answers the same plan again from the cache, even with another radius (no request)', async () => {
    const spy = mockFetchEach(() =>
      jsonResponse({
        places: [gp('near', 'Near', 'museum', 500), gp('mid', 'Mid', 'museum', 4000)],
      }),
    );
    const { provider, quota } = build();
    expect((await provider.searchText(params({ radiusMeters: 1000 }))).map((p) => p.id)).toEqual([
      'near',
    ]);
    expect((await provider.searchText(params({ radiusMeters: 5000 }))).map((p) => p.id)).toEqual([
      'near',
      'mid',
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(quota.used).toBe(1);
  });

  it('does not cache an answer with a failed request, and throws when all fail', async () => {
    const spy = mockFetch(
      jsonResponse({ places: [gp('m1', 'M', 'museum')] }),
      jsonResponse({}, 500),
      jsonResponse({ places: [] }),
      jsonResponse({ places: [] }),
    );
    const { provider } = build();
    const two = params({
      queries: [
        { interest: 'museums', query: 'a' },
        { interest: 'museums', query: 'b' },
      ],
    });
    await expect(provider.searchText(two)).resolves.toHaveLength(1);
    await provider.searchText(two);
    expect(spy).toHaveBeenCalledTimes(4);

    jest.restoreAllMocks();
    mockFetch(jsonResponse({}, 500));
    await expect(build().provider.searchText(params())).rejects.toThrow();
  });

  it('counts every request against the daily Google cap (503 when used up)', async () => {
    mockFetchEach(() => jsonResponse({ places: [] }));
    const { provider } = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    await provider.searchText(params());
    await expect(
      provider.searchText(params({ queries: [{ interest: 'museums', query: 'other' }] })),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('makes no request for an empty plan', async () => {
    const spy = mockFetch();
    await expect(build().provider.searchText(params({ queries: [] }))).resolves.toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});
