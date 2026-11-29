import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { offsetMeters } from '../src/places/geo';
import { GOOGLE_UPSTREAM_ERROR_MESSAGE, GoogleApiClient } from '../src/places/google-api.client';
import {
  BASIC_FIELD_MASK,
  GooglePlacesProvider,
  SEARCH_NEARBY_URL,
} from '../src/places/google-places.provider';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import { GOOGLE_SEARCH_TYPES_BY_INTEREST } from '../src/places/google-type-map';
import type { SearchNearbyParams } from '../src/places/place.types';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const CENTER = { lat: 50.0875, lng: 14.4213 };

const googlePlace = (id: string, name: string, types: string[], north: number, east: number) => {
  const p = offsetMeters(CENTER, north, east);
  return {
    id,
    displayName: { text: name, languageCode: 'en' },
    location: { latitude: p.lat, longitude: p.lng },
    formattedAddress: `${name} street 1`,
    types,
  };
};

const params = (overrides: Partial<SearchNearbyParams> = {}): SearchNearbyParams => ({
  ...CENTER,
  radiusMeters: 2000,
  interests: ['museums', 'history_sites'],
  limit: 20,
  ...overrides,
});

const build = (env: Record<string, string> = {}) => {
  const config = stubConfig({ GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY, ...env });
  const quota = new GoogleQuotaService(config);
  const provider = new GooglePlacesProvider(new GoogleApiClient(config, quota), config);
  return { provider, quota };
};

describe('GooglePlacesProvider (unit, mocked fetch)', () => {
  let logSpy: jest.SpyInstance;

  beforeEach(() => {
    logSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('request', () => {
    it('POSTs to searchNearby with the key and basic field mask headers', async () => {
      const fetchSpy = mockFetch(jsonResponse({ places: [] }));
      await build().provider.searchNearby(params());

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const { url, init } = fetchCall(fetchSpy);
      expect(url.toString()).toBe(SEARCH_NEARBY_URL);
      expect(url.searchParams.has('key')).toBe(false);
      expect(init.method).toBe('POST');

      const headers = init.headers as Record<string, string>;
      expect(headers['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
      expect(headers['X-Goog-FieldMask']).toBe(
        'places.id,places.displayName,places.location,places.formattedAddress,places.types,places.primaryType',
      );
      expect(headers['X-Goog-FieldMask']).not.toMatch(/rating|OpeningHours/);
    });

    it('sends mapped types, the circle and maxResultCount capped at 20', async () => {
      const fetchSpy = mockFetch(jsonResponse({}));
      await build().provider.searchNearby(params({ limit: 50 }));

      const body = JSON.parse(String(fetchCall(fetchSpy).init.body));
      expect(body.maxResultCount).toBe(20);
      expect(body.locationRestriction).toEqual({
        circle: { center: { latitude: CENTER.lat, longitude: CENTER.lng }, radius: 2000 },
      });
      expect(body.includedTypes).toEqual(
        expect.arrayContaining(['museum', 'historical_landmark', 'monument']),
      );
      expect(new Set(body.includedTypes).size).toBe(body.includedTypes.length);
    });

    it('uses limit as maxResultCount when it is below 20', async () => {
      const fetchSpy = mockFetch(jsonResponse({}));
      await build().provider.searchNearby(params({ limit: 5 }));
      expect(JSON.parse(String(fetchCall(fetchSpy).init.body)).maxResultCount).toBe(5);
    });

    it('sends no includedTypes when the trip has no interests', async () => {
      const fetchSpy = mockFetch(jsonResponse({}));
      await build().provider.searchNearby(params({ interests: [] }));
      expect(JSON.parse(String(fetchCall(fetchSpy).init.body))).not.toHaveProperty('includedTypes');
    });

    it('makes no request when no interest maps to a Google type', async () => {
      jest.replaceProperty(GOOGLE_SEARCH_TYPES_BY_INTEREST, 'photography', []);
      const fetchSpy = mockFetch();
      const { provider, quota } = build();
      await expect(provider.searchNearby(params({ interests: ['photography'] }))).resolves.toEqual(
        [],
      );
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(quota.used).toBe(0);
    });

    it('adds rating and opening hours only when the flag is on', async () => {
      const fetchSpy = mockFetch(
        jsonResponse({
          places: [
            {
              ...googlePlace('g1', 'Museum', ['museum'], 100, 0),
              rating: 4.7,
              regularOpeningHours: { weekdayDescriptions: ['Monday: 9 AM-5 PM'] },
            },
          ],
        }),
      );
      const places = await build({
        GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'true',
      }).provider.searchNearby(params());

      const mask = (fetchCall(fetchSpy).init.headers as Record<string, string>)['X-Goog-FieldMask'];
      expect(mask.startsWith(BASIC_FIELD_MASK)).toBe(true);
      expect(mask).toContain('places.rating');
      expect(mask).toContain('places.regularOpeningHours.weekdayDescriptions');
      expect(places[0]).toMatchObject({ rating: 4.7, openingHours: ['Monday: 9 AM-5 PM'] });
    });
  });

  describe('mapping', () => {
    it('maps to Place with source google, verified true and haversine distance', async () => {
      mockFetch(
        jsonResponse({ places: [googlePlace('g1', 'National Museum', ['museum'], 1000, 0)] }),
      );
      const [place] = await build().provider.searchNearby(params());

      expect(place).toEqual({
        id: 'g1',
        name: 'National Museum',
        category: 'museums',
        lat: expect.any(Number),
        lng: expect.any(Number),
        address: 'National Museum street 1',
        distanceMeters: expect.any(Number),
        source: 'google',
        verified: true,
      });
      expect(Number.isInteger(place.distanceMeters)).toBe(true);
      expect(place.distanceMeters).toBeGreaterThanOrEqual(995);
      expect(place.distanceMeters).toBeLessThanOrEqual(1005);
    });

    it('ignores rating/hours from Google when the flag is off', async () => {
      mockFetch(
        jsonResponse({
          places: [{ ...googlePlace('g1', 'M', ['museum'], 10, 0), rating: 5 }],
        }),
      );
      const [place] = await build().provider.searchNearby(params());
      expect(place).not.toHaveProperty('rating');
      expect(place).not.toHaveProperty('openingHours');
    });

    it('picks the first requested interest whose types match', async () => {
      const both = googlePlace('g1', 'Castle Museum', ['castle', 'museum'], 10, 0);
      mockFetch(jsonResponse({ places: [both] }), jsonResponse({ places: [both] }));
      const { provider } = build();

      const [a] = await provider.searchNearby(params({ interests: ['museums', 'history_sites'] }));
      const [b] = await provider.searchNearby(params({ interests: ['history_sites', 'museums'] }));
      expect(a.category).toBe('museums');
      expect(b.category).toBe('history_sites');
    });

    it('sorts by distance, drops places outside the radius, unmatched or incomplete', async () => {
      mockFetch(
        jsonResponse({
          places: [
            googlePlace('far', 'Far', ['museum'], 1500, 0),
            googlePlace('near', 'Near', ['museum'], 200, 0),
            googlePlace('outside', 'Outside', ['museum'], 2500, 0),
            googlePlace('wrong-type', 'Hotel', ['lodging'], 50, 0),
            { id: 'no-location', displayName: { text: 'X' }, types: ['museum'] },
          ],
        }),
      );
      const places = await build().provider.searchNearby(params());
      expect(places.map((p) => p.id)).toEqual(['near', 'far']);
    });

    it('applies limit after sorting', async () => {
      mockFetch(
        jsonResponse({
          places: [
            googlePlace('c', 'C', ['museum'], 300, 0),
            googlePlace('a', 'A', ['museum'], 100, 0),
            googlePlace('b', 'B', ['museum'], 200, 0),
          ],
        }),
      );
      const places = await build().provider.searchNearby(params({ limit: 2 }));
      expect(places.map((p) => p.id)).toEqual(['a', 'b']);
    });

    it('returns [] when Google returns no places field', async () => {
      mockFetch(jsonResponse({}));
      await expect(build().provider.searchNearby(params())).resolves.toEqual([]);
    });
  });

  describe('category from primaryType', () => {
    const withPrimary = (
      id: string,
      name: string,
      primaryType: string | undefined,
      types: string[],
      north = 100,
    ) => ({ ...googlePlace(id, name, types, north, 0), primaryType });

    it('drops hotels and concert halls that list cafe in types (coffee_and_cafes)', async () => {
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('hotel', 'Grand Hotel', 'hotel', [
              'hotel',
              'lodging',
              'cafe',
              'restaurant',
            ]),
            withPrimary('hall', 'Rudolfinum', 'concert_hall', ['concert_hall', 'cafe']),
            withPrimary('cafe', 'Real Cafe', 'cafe', ['cafe', 'food'], 200),
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['street_food', 'coffee_and_cafes'] }),
      );
      expect(places.map((p) => [p.id, p.category])).toEqual([['cafe', 'coffee_and_cafes']]);
    });

    it('drops hotels and railway restaurants that list bar in types (bars_and_cocktails)', async () => {
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('hotel', 'Hotel Bar', 'hotel', ['hotel', 'bar', 'lodging']),
            withPrimary('rail', 'Station Restaurant', 'restaurant', ['restaurant', 'bar']),
            withPrimary('train', 'Dining Car', 'train_station', ['train_station', 'bar']),
            withPrimary('bar', 'Real Cocktail Bar', 'cocktail_bar', ['cocktail_bar', 'bar'], 300),
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['bars_and_cocktails', 'nightlife'] }),
      );
      expect(places.map((p) => [p.id, p.category])).toEqual([['bar', 'bars_and_cocktails']]);
    });

    it('uses primaryType even when types would match an earlier interest', async () => {
      mockFetch(
        jsonResponse({
          places: [withPrimary('club', 'Club', 'night_club', ['bar', 'night_club'])],
        }),
      );
      const [place] = await build().provider.searchNearby(
        params({ interests: ['bars_and_cocktails', 'nightlife'] }),
      );
      expect(place.category).toBe('nightlife');
    });

    it('picks the first requested interest when primaryType maps to several', async () => {
      const club = withPrimary('club', 'Club', 'night_club', ['night_club']);
      mockFetch(jsonResponse({ places: [club] }), jsonResponse({ places: [club] }));
      const { provider } = build();
      const [a] = await provider.searchNearby(params({ interests: ['clubs', 'nightlife'] }));
      const [b] = await provider.searchNearby(params({ interests: ['nightlife', 'clubs'] }));
      expect(a.category).toBe('clubs');
      expect(b.category).toBe('nightlife');
    });

    it('falls back to types only when primaryType is missing', async () => {
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('no-primary', 'Old Listing', undefined, ['lodging', 'cafe']),
            withPrimary('empty-primary', 'Blank', '', ['cafe'], 150),
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['coffee_and_cafes'] }),
      );
      expect(places.map((p) => [p.id, p.category])).toEqual([
        ['no-primary', 'coffee_and_cafes'],
        ['empty-primary', 'coffee_and_cafes'],
      ]);
    });

    it('with no interests, keeps a place whose primaryType maps to any interest', async () => {
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('museum', 'Museum', 'museum', ['museum']),
            withPrimary('hotel', 'Hotel', 'hotel', ['hotel', 'museum'], 120),
          ],
        }),
      );
      const places = await build().provider.searchNearby(params({ interests: [] }));
      expect(places.map((p) => [p.id, p.category])).toEqual([['museum', 'museums']]);
    });
  });

  describe('accepted primary types (wider than search types)', () => {
    const at = (id: string, primaryType: string, north: number) => ({
      ...googlePlace(id, `Place ${id}`, [primaryType], north, 0),
      primaryType,
    });
    const run = async (interests: SearchNearbyParams['interests'], places: unknown[]) => {
      const fetchSpy = mockFetch(jsonResponse({ places }));
      const result = await build().provider.searchNearby(params({ interests }));
      const body = JSON.parse(String(fetchCall(fetchSpy).init.body));
      return { result: result.map((p) => [p.id, p.category]), includedTypes: body.includedTypes };
    };

    it.each([
      ['bars_and_cocktails', ['irish_pub', 'pub', 'bar_and_grill', 'brewpub', 'beer_garden']],
      ['nightlife', ['live_music_venue']],
      ['live_music', ['live_music_venue', 'concert_hall']],
      ['history_sites', ['city_hall', 'cemetery', 'historical_landmark', 'monument']],
      ['scenic_views', ['tourist_attraction']],
      ['photography', ['tourist_attraction']],
      ['coffee_and_cafes', ['bakery', 'bistro', 'breakfast_restaurant']],
      ['street_food', ['fast_food_restaurant', 'deli', 'sandwich_shop']],
    ] as const)('%s keeps results with primaryType %p', async (interest, types) => {
      const { result } = await run(
        [interest],
        types.map((t, i) => at(t, t, 100 + i * 100)),
      );
      expect(result).toEqual(types.map((t) => [t, interest]));
    });

    it('keeps The Dubliner (irish_pub) and the old town hall (city_hall)', async () => {
      const { result } = await run(
        ['bars_and_cocktails', 'history_sites'],
        [
          {
            ...googlePlace('dub', 'The Dubliner', ['irish_pub', 'bar'], 100, 0),
            primaryType: 'irish_pub',
          },
          {
            ...googlePlace(
              'hall',
              'Staroměstská radnice',
              ['city_hall', 'tourist_attraction'],
              200,
              0,
            ),
            primaryType: 'city_hall',
          },
        ],
      );
      expect(result).toEqual([
        ['dub', 'bars_and_cocktails'],
        ['hall', 'history_sites'],
      ]);
    });

    it.each([
      ['coffee_and_cafes', 'restaurant'],
      ['coffee_and_cafes', 'hotel'],
      ['coffee_and_cafes', 'ice_cream_shop'],
      ['bars_and_cocktails', 'restaurant'],
      ['bars_and_cocktails', 'hotel'],
      ['street_food', 'restaurant'],
      ['history_sites', 'art_gallery'],
      ['scenic_views', 'hotel'],
    ] as const)('%s still drops primaryType %s', async (interest, primaryType) => {
      const { result } = await run([interest], [at('x', primaryType, 100)]);
      expect(result).toEqual([]);
    });

    it('does not send the extra accepted types to Google', async () => {
      const { includedTypes } = await run(['bars_and_cocktails', 'coffee_and_cafes'], []);
      expect(includedTypes).toEqual(['bar', 'cocktail_bar', 'lounge_bar', 'cafe', 'coffee_shop']);
    });

    it('now searches photography with tourist_attraction', async () => {
      const { includedTypes } = await run(['photography'], []);
      expect(includedTypes).toEqual(['tourist_attraction']);
    });

    it('resolves tourist_attraction by interest order (scenic_views vs photography)', async () => {
      const place = at('t', 'tourist_attraction', 100);
      expect((await run(['scenic_views', 'photography'], [place])).result).toEqual([
        ['t', 'scenic_views'],
      ]);
      expect((await run(['photography', 'scenic_views'], [place])).result).toEqual([
        ['t', 'photography'],
      ]);
    });

    it('does not widen the no-primaryType fallback with the extra types', async () => {
      const { result } = await run(
        ['bars_and_cocktails'],
        [{ ...googlePlace('np', 'No Primary', ['irish_pub'], 100, 0) }],
      );
      expect(result).toEqual([]);
    });
  });

  describe('deduplication', () => {
    it('keeps one of two places with the same normalized name within 50 m (the nearer)', async () => {
      mockFetch(
        jsonResponse({
          places: [
            { ...googlePlace('far-copy', 'Café  Louvre!', ['cafe'], 330, 0), primaryType: 'cafe' },
            { ...googlePlace('near-copy', 'cafe louvre', ['cafe'], 300, 0), primaryType: 'cafe' },
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['coffee_and_cafes'] }),
      );
      expect(places.map((p) => p.id)).toEqual(['near-copy']);
    });

    it('keeps both when the same name is more than 50 m apart (e.g. a chain)', async () => {
      mockFetch(
        jsonResponse({
          places: [
            { ...googlePlace('a', 'Costa Coffee', ['cafe'], 100, 0), primaryType: 'cafe' },
            { ...googlePlace('b', 'Costa Coffee', ['cafe'], 180, 0), primaryType: 'cafe' },
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['coffee_and_cafes'] }),
      );
      expect(places.map((p) => p.id)).toEqual(['a', 'b']);
    });

    it('keeps both when different names are close together', async () => {
      mockFetch(
        jsonResponse({
          places: [
            { ...googlePlace('a', 'Cafe One', ['cafe'], 100, 0), primaryType: 'cafe' },
            { ...googlePlace('b', 'Cafe Two', ['cafe'], 105, 0), primaryType: 'cafe' },
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['coffee_and_cafes'] }),
      );
      expect(places).toHaveLength(2);
    });

    it('dedupes before applying limit', async () => {
      mockFetch(
        jsonResponse({
          places: [
            { ...googlePlace('a1', 'Alpha', ['cafe'], 100, 0), primaryType: 'cafe' },
            { ...googlePlace('a2', 'ALPHA', ['cafe'], 110, 0), primaryType: 'cafe' },
            { ...googlePlace('b', 'Beta', ['cafe'], 400, 0), primaryType: 'cafe' },
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['coffee_and_cafes'], limit: 2 }),
      );
      expect(places.map((p) => p.id)).toEqual(['a1', 'b']);
    });
  });

  describe('languageCode', () => {
    it("defaults to 'en'", async () => {
      const fetchSpy = mockFetch(jsonResponse({}));
      await build().provider.searchNearby(params());
      expect(JSON.parse(String(fetchCall(fetchSpy).init.body)).languageCode).toBe('en');
    });

    it('sends the given languageCode', async () => {
      const fetchSpy = mockFetch(jsonResponse({}));
      await build().provider.searchNearby(params({ languageCode: 'he' }));
      expect(JSON.parse(String(fetchCall(fetchSpy).init.body)).languageCode).toBe('he');
    });
  });

  describe('errors', () => {
    it.each([400, 403, 429, 500])(
      'turns upstream %i into a 502 without leaking the key or body',
      async (status) => {
        const upstreamBody = { error: { message: `secret upstream detail ${TEST_GOOGLE_KEY}` } };
        mockFetch(jsonResponse(upstreamBody, status));

        const err = await build()
          .provider.searchNearby(params())
          .catch((e: unknown) => e);
        expect(err).toBeInstanceOf(BadGatewayException);
        const response = JSON.stringify((err as BadGatewayException).getResponse());
        expect(response).toContain(GOOGLE_UPSTREAM_ERROR_MESSAGE);
        expect(response).not.toContain(TEST_GOOGLE_KEY);
        expect(response).not.toContain('secret upstream detail');

        const logged = JSON.stringify(logSpy.mock.calls);
        expect(logged).toContain(String(status));
        expect(logged).not.toContain(TEST_GOOGLE_KEY);
        expect(logged).not.toContain('secret upstream detail');
      },
    );

    it('turns a network failure into a 502 and logs only the error name', async () => {
      mockFetch(new TypeError(`fetch failed for ${SEARCH_NEARBY_URL}?key=${TEST_GOOGLE_KEY}`));
      await expect(build().provider.searchNearby(params())).rejects.toBeInstanceOf(
        BadGatewayException,
      );
      expect(JSON.stringify(logSpy.mock.calls)).not.toContain(TEST_GOOGLE_KEY);
    });

    it('turns invalid JSON into a 502', async () => {
      mockFetch(new Response('<html>oops</html>', { status: 200 }));
      await expect(build().provider.searchNearby(params())).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('returns 503 and makes no request when the key is missing', async () => {
      const fetchSpy = mockFetch();
      const config = stubConfig({});
      const provider = new GooglePlacesProvider(
        new GoogleApiClient(config, new GoogleQuotaService(config)),
        config,
      );
      await expect(provider.searchNearby(params())).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});

describe('GooglePlacesProvider onDropped debug hook (unit, mocked fetch)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const at = (
    id: string,
    name: string,
    primaryType: string | undefined,
    types: string[],
    north: number,
  ) => {
    const p = offsetMeters(CENTER, north, 0);
    return {
      id,
      displayName: { text: name },
      location: { latitude: p.lat, longitude: p.lng },
      types,
      primaryType,
    };
  };

  it('reports every dropped result with name, primaryType and reason, from the same response', async () => {
    const fetchSpy = mockFetch(
      jsonResponse({
        places: [
          at('bar', 'Real Bar', 'bar', ['bar'], 100),
          at('rest', 'Station Restaurant', 'restaurant', ['restaurant', 'bar'], 150),
          at('hotel', 'Hotel', 'hotel', ['hotel', 'bar'], 200),
          at('old', 'Old Listing', undefined, ['lodging'], 250),
          at('far', 'Far Bar', 'bar', ['bar'], 2500),
          at('dup', 'real bar', 'bar', ['bar'], 120),
          at('b2', 'Second Bar', 'bar', ['bar'], 300),
          { id: 'broken', primaryType: 'bar' },
        ],
      }),
    );
    const { provider } = build();
    const onDropped = jest.fn();
    provider.onDropped = onDropped;

    const places = await provider.searchNearby(
      params({ interests: ['bars_and_cocktails'], limit: 1 }),
    );

    expect(places.map((p) => p.id)).toEqual(['bar']);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(onDropped).toHaveBeenCalledTimes(1);
    expect(onDropped.mock.calls[0][0]).toEqual(
      expect.arrayContaining([
        {
          name: 'Station Restaurant',
          primaryType: 'restaurant',
          reason: 'primaryType not in interests',
        },
        { name: 'Hotel', primaryType: 'hotel', reason: 'primaryType not in interests' },
        { name: 'Old Listing', primaryType: undefined, reason: 'no matching type' },
        { name: 'Far Bar', primaryType: 'bar', reason: 'outside radius' },
        { name: 'real bar', primaryType: 'bar', reason: 'duplicate' },
        { name: 'Second Bar', primaryType: 'bar', reason: 'over limit' },
        { name: '(no name)', primaryType: 'bar', reason: 'missing fields' },
      ]),
    );
    expect(onDropped.mock.calls[0][0]).toHaveLength(7);
  });

  it('works the same without a hook, and does not change the results', async () => {
    const response = {
      places: [
        at('bar', 'Real Bar', 'bar', ['bar'], 100),
        at('hotel', 'Hotel', 'hotel', ['bar'], 200),
      ],
    };
    mockFetch(jsonResponse(response), jsonResponse(response));
    const { provider } = build();
    const without = await provider.searchNearby(params({ interests: ['bars_and_cocktails'] }));
    provider.onDropped = jest.fn();
    const withHook = await provider.searchNearby(params({ interests: ['bars_and_cocktails'] }));
    expect(withHook).toEqual(without);
  });

  it('reports an empty list when no interest maps to a Google type (no request)', async () => {
    jest.replaceProperty(GOOGLE_SEARCH_TYPES_BY_INTEREST, 'photography', []);
    const fetchSpy = mockFetch();
    const { provider } = build();
    const onDropped = jest.fn();
    provider.onDropped = onDropped;
    await provider.searchNearby(params({ interests: ['photography'] }));
    expect(onDropped).toHaveBeenCalledWith([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('reports an empty list when nothing was dropped', async () => {
    mockFetch(jsonResponse({ places: [at('bar', 'Real Bar', 'bar', ['bar'], 100)] }));
    const { provider } = build();
    const onDropped = jest.fn();
    provider.onDropped = onDropped;
    await provider.searchNearby(params({ interests: ['bars_and_cocktails'] }));
    expect(onDropped).toHaveBeenCalledWith([]);
  });
});
