import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { offsetMeters } from '../src/places/geo';
import { GOOGLE_UPSTREAM_ERROR_MESSAGE, GoogleApiClient } from '../src/places/google-api.client';
import {
  BASIC_FIELD_MASK,
  GooglePlacesProvider,
  MAX_TOTAL_RESULTS,
  SEARCH_CACHE_TTL_MS,
  SEARCH_CONCURRENCY,
  SEARCH_NEARBY_URL,
} from '../src/places/google-places.provider';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  GOOGLE_SEARCH_TYPES_BY_INTEREST,
  CUISINE_REQUESTS,
  cuisinePlanFor,
  MAX_REQUESTS_PAGE_OPEN,
  RESTAURANT_CUISINE_SEARCHES,
  searchPlanFor,
} from '../src/places/google-type-map';
import type { SearchNearbyParams } from '../src/places/place.types';
import { TRIP_INTERESTS } from '../src/trips/trip-options';
import {
  fetchBodies,
  fetchCall,
  jsonResponse,
  mockFetch,
  mockFetchEach,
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
    // An open place: passes the verification rule (place-verification.ts).
    businessStatus: 'OPERATIONAL',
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
      await build().provider.searchNearby(params({ interests: ['museums'] }));

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const { url, init } = fetchCall(fetchSpy);
      expect(url.toString()).toBe(SEARCH_NEARBY_URL);
      expect(url.searchParams.has('key')).toBe(false);
      expect(init.method).toBe('POST');

      const headers = init.headers as Record<string, string>;
      expect(headers['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
      expect(headers['X-Goog-FieldMask']).toBe(
        'places.id,places.displayName,places.location,places.formattedAddress,places.types,places.primaryType,places.businessStatus',
      );
      expect(headers['X-Goog-FieldMask']).not.toMatch(/rating|OpeningHours/i);
    });

    it('sends one request per interest with its own types, the circle and 20 results each', async () => {
      const fetchSpy = mockFetchEach(() => jsonResponse({}));
      await build().provider.searchNearby(params({ limit: 5 }));

      const bodies = fetchBodies(fetchSpy);
      expect(bodies.map((b) => b.includedTypes)).toEqual([
        [...GOOGLE_SEARCH_TYPES_BY_INTEREST.museums],
        [...GOOGLE_SEARCH_TYPES_BY_INTEREST.history_sites],
      ]);
      for (const body of bodies) {
        // Always the maximum: the limit applies after merging.
        expect(body.maxResultCount).toBe(20);
        expect(body.locationRestriction).toEqual({
          circle: { center: { latitude: CENTER.lat, longitude: CENTER.lng }, radius: 2000 },
        });
      }
    });

    it('uses the default interest set when the trip has none (no cuisine requests)', async () => {
      const fetchSpy = mockFetchEach(() => jsonResponse({}));
      await build().provider.searchNearby(params({ interests: [] }));

      const bodies = fetchBodies(fetchSpy);
      expect(bodies).toHaveLength(searchPlanFor([]).length);
      expect(bodies.every((b) => Array.isArray(b.includedTypes))).toBe(true);
      expect(bodies.map((b) => b.includedTypes)).toContainEqual([
        'restaurant',
        'fine_dining_restaurant',
      ]);
      expect(bodies.map((b) => b.includedTypes)).not.toContainEqual(['italian_restaurant']);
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

    it('adds only rating and rating count when the flag is on', async () => {
      const fetchSpy = mockFetch(
        jsonResponse({
          places: [
            {
              ...googlePlace('g1', 'Museum', ['museum'], 100, 0),
              rating: 4.7,
              userRatingCount: 1284,
              regularOpeningHours: { weekdayDescriptions: ['Monday: 9 AM-5 PM'] },
            },
          ],
        }),
      );
      const places = await build({
        GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'true',
      }).provider.searchNearby(params({ interests: ['museums'] }));

      const mask = (fetchCall(fetchSpy).init.headers as Record<string, string>)['X-Goog-FieldMask'];
      expect(mask.startsWith(BASIC_FIELD_MASK)).toBe(true);
      expect(mask).toBe(`${BASIC_FIELD_MASK},places.rating,places.userRatingCount`);
      expect(mask).not.toMatch(/OpeningHours|reviews|photos|editorialSummary/);
      expect(places[0]).toMatchObject({ rating: 4.7, userRatingCount: 1284 });
      expect(places[0]).not.toHaveProperty('openingHours');
    });

    it('drops a rating or count that is not a valid value', async () => {
      mockFetch(
        jsonResponse({
          places: [
            { ...googlePlace('g1', 'A', ['museum'], 10, 0), rating: 7, userRatingCount: -3 },
            { ...googlePlace('g2', 'B', ['museum'], 20, 0), rating: '4.5', userRatingCount: 2.5 },
          ],
        }),
      );
      const places = await build({
        GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS: 'true',
      }).provider.searchNearby(params({ interests: ['museums'] }));
      for (const place of places) {
        expect(place).not.toHaveProperty('rating');
        expect(place).not.toHaveProperty('userRatingCount');
      }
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
          places: [{ ...googlePlace('g1', 'M', ['museum'], 10, 0), rating: 5, userRatingCount: 9 }],
        }),
      );
      const [place] = await build().provider.searchNearby(params());
      expect(place).not.toHaveProperty('rating');
      expect(place).not.toHaveProperty('userRatingCount');
      expect(place).not.toHaveProperty('openingHours');
    });

    it('picks the first requested interest whose types match', async () => {
      const both = googlePlace('g1', 'Castle Museum', ['castle', 'museum'], 10, 0);
      mockFetchEach(() => jsonResponse({ places: [both] }));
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

    it('returns restaurants of any cuisine, incl. fine dining, as "restaurants" and drops hotels', async () => {
      const fetchSpy = mockFetch(
        jsonResponse({
          places: [
            withPrimary('italian', 'Trattoria', 'italian_restaurant', [
              'italian_restaurant',
              'restaurant',
            ]),
            withPrimary(
              'chef',
              'Chef Table',
              'fine_dining_restaurant',
              ['fine_dining_restaurant', 'restaurant'],
              200,
            ),
            withPrimary('plain', 'Plain Restaurant', 'restaurant', ['restaurant', 'food'], 300),
            withPrimary('hotel', 'Hotel With Restaurant', 'hotel', [
              'hotel',
              'lodging',
              'restaurant',
            ]),
          ],
        }),
      );
      const places = await build().provider.searchNearby(params({ interests: ['restaurants'] }));

      expect(places.map((p) => [p.id, p.category])).toEqual([
        ['italian', 'restaurants'],
        ['chef', 'restaurants'],
        ['plain', 'restaurants'],
      ]);
      const body = JSON.parse(fetchCall(fetchSpy).init.body as string);
      expect(body.includedTypes).toEqual(['restaurant', 'fine_dining_restaurant']);
    });

    it('keeps street-food places out of "restaurants"', async () => {
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('falafel', 'Falafel', 'falafel_restaurant', [
              'falafel_restaurant',
              'restaurant',
            ]),
          ],
        }),
      );
      await expect(
        build().provider.searchNearby(params({ interests: ['restaurants'] })),
      ).resolves.toEqual([]);
      mockFetch(
        jsonResponse({
          places: [
            withPrimary('falafel', 'Falafel', 'falafel_restaurant', [
              'falafel_restaurant',
              'restaurant',
            ]),
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['restaurants', 'street_food'] }),
      );
      expect(places.map((p) => p.category)).toEqual(['street_food']);
    });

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
      mockFetchEach(() => jsonResponse({ places: [club] }));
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
      const fetchSpy = mockFetchEach(() => jsonResponse({ places }));
      const result = await build().provider.searchNearby(params({ interests }));
      const includedTypes = fetchBodies(fetchSpy).flatMap((b) => b.includedTypes as string[]);
      return { result: result.map((p) => [p.id, p.category]), includedTypes };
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
      businessStatus: 'OPERATIONAL',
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
        // No name or location: fails the verification rule (hidden and counted).
        { name: '(no name)', primaryType: 'bar', reason: 'not verified' },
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

describe('GooglePlacesProvider: several requests per search (unit, mocked fetch)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const at = (id: string, name: string, primaryType: string, north: number, east = 0) => ({
    ...googlePlace(id, name, [primaryType], north, east),
    primaryType,
  });

  /** Answers each request by its first includedTypes value. */
  const byFirstType = (answers: Record<string, unknown[]>) => (init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { includedTypes: string[] };
    return jsonResponse({ places: answers[body.includedTypes[0]] ?? [] });
  };

  describe('search plan', () => {
    it('makes one request per interest and merges interests that share all types', () => {
      expect(searchPlanFor(['museums', 'bars_and_cocktails'])).toEqual([
        [...GOOGLE_SEARCH_TYPES_BY_INTEREST.museums],
        [...GOOGLE_SEARCH_TYPES_BY_INTEREST.bars_and_cocktails],
      ]);
    });

    it('does not add cuisine requests on page open, even with restaurants', () => {
      expect(searchPlanFor(['restaurants'])).toEqual([['restaurant', 'fine_dining_restaurant']]);
    });

    it('has 8 on-demand cuisine requests, only when the search has restaurants', () => {
      expect(cuisinePlanFor(['restaurants', 'museums'])).toHaveLength(8);
      expect(cuisinePlanFor(['restaurants'])).toContainEqual(['sushi_restaurant']);
      expect(cuisinePlanFor(['restaurants'])).toContainEqual(['vegan_restaurant']);
      expect(cuisinePlanFor(['museums'])).toEqual([]);
      // No interests = the default mix, which has restaurants.
      expect(cuisinePlanFor([])).toHaveLength(8);
    });

    it('has known worst cases: 25 on page open, 8 more for the restaurants chip', () => {
      expect(MAX_REQUESTS_PAGE_OPEN).toBe(25);
      expect(CUISINE_REQUESTS).toBe(8);
    });
  });

  it('merges the requests, dedupes by place id and then by name within 50 m, sorted by distance', async () => {
    mockFetchEach(
      byFirstType({
        museum: [at('m1', 'City Museum', 'museum', 300), at('shared', 'Old Castle', 'castle', 100)],
        historical_landmark: [
          at('shared', 'Old Castle', 'castle', 100),
          at('h2', 'city museum', 'museum', 320), // same name, 20 m from m1
          at('h3', 'Town Gate', 'historical_landmark', 50),
        ],
      }),
    );
    const places = await build().provider.searchNearby(params());
    expect(places.map((p) => p.id)).toEqual(['h3', 'shared', 'm1']);
  });

  it('returns many more than 20 places when several interests each fill their 20', async () => {
    const twenty = (prefix: string, type: string) =>
      Array.from({ length: 20 }, (_, i) =>
        at(`${prefix}${i}`, `${prefix} ${i}`, type, 10 + i * 30),
      );
    mockFetchEach(byFirstType({ museum: twenty('mus', 'museum'), bar: twenty('bar', 'bar') }));
    const places = await build().provider.searchNearby(
      params({ interests: ['museums', 'bars_and_cocktails'], limit: 200 }),
    );
    expect(places).toHaveLength(40);
  });

  it(`caps the total at ${MAX_TOTAL_RESULTS} and applies limit after merging`, async () => {
    const many = (prefix: string) =>
      Array.from({ length: 20 }, (_, i) => at(`${prefix}${i}`, `${prefix} ${i}`, 'museum', i, i));
    let n = 0;
    mockFetchEach(() => jsonResponse({ places: many(`p${n++}-`) }));
    const { provider } = build();
    const everything = [...TRIP_INTERESTS];

    const all = await provider.searchNearby(params({ interests: everything, limit: 500 }));
    expect(all).toHaveLength(MAX_TOTAL_RESULTS);
    const few = await provider.searchNearby(params({ interests: everything, limit: 7 }));
    expect(few).toHaveLength(7);
  });

  describe('on-demand cuisine searches (cuisines: true)', () => {
    it('sends only the 8 cuisine requests and returns restaurants with their cuisine', async () => {
      const fetchSpy = mockFetchEach(
        byFirstType({
          sushi_restaurant: [at('su', 'Sushi Ya', 'sushi_restaurant', 40)],
          vegan_restaurant: [at('vg', 'Green Plate', 'vegan_restaurant', 20)],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['museums', 'restaurants'], cuisines: true }),
      );

      expect(fetchBodies(fetchSpy).map((b) => b.includedTypes)).toEqual(
        RESTAURANT_CUISINE_SEARCHES.map((types) => [...types]),
      );
      expect(places.map((p) => [p.id, p.category, p.subcategory])).toEqual([
        ['vg', 'restaurants', 'vegan'],
        ['su', 'restaurants', 'sushi'],
      ]);
    });

    it('makes no request when the trip has no restaurants', async () => {
      const fetchSpy = mockFetchEach(() => jsonResponse({ places: [] }));
      await expect(
        build().provider.searchNearby(params({ interests: ['museums'], cuisines: true })),
      ).resolves.toEqual([]);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('caches page-open and cuisine searches separately', async () => {
      const fetchSpy = mockFetchEach(() => jsonResponse({ places: [] }));
      const { provider } = build();
      const trip = params({ interests: ['restaurants'] });

      await provider.searchNearby(trip);
      await provider.searchNearby({ ...trip, cuisines: true });
      await provider.searchNearby(trip);
      await provider.searchNearby({ ...trip, cuisines: true });
      expect(fetchSpy).toHaveBeenCalledTimes(1 + CUISINE_REQUESTS);
    });
  });

  describe('restaurant subcategory', () => {
    it('maps the primaryType to a cuisine group, only for restaurants', async () => {
      mockFetchEach(() =>
        jsonResponse({
          places: [
            at('it', 'Trattoria', 'italian_restaurant', 10),
            at('ra', 'Ramen Ya', 'ramen_restaurant', 20),
            at('fd', 'Chef Table', 'fine_dining_restaurant', 30),
            at('ff', 'Burger Stop', 'fast_food_restaurant', 40),
            at('th', 'Thai Garden', 'thai_restaurant', 50),
            at('ve', 'Green Plate', 'vegetarian_restaurant', 60),
            at('pl', 'Plain Restaurant', 'restaurant', 70),
            at('mu', 'Museum', 'museum', 80),
          ],
        }),
      );
      const places = await build().provider.searchNearby(
        params({ interests: ['restaurants', 'museums'], limit: 50 }),
      );
      expect(places.map((p) => [p.id, p.category, p.subcategory])).toEqual([
        ['it', 'restaurants', 'italian'],
        ['ra', 'restaurants', 'ramen'],
        ['fd', 'restaurants', 'fine_dining'],
        ['ff', 'restaurants', 'fast_food'],
        ['th', 'restaurants', 'asian'],
        ['ve', 'restaurants', 'vegetarian'],
        ['pl', 'restaurants', undefined],
        ['mu', 'museums', undefined],
      ]);
    });

    it('gives no subcategory when fast food is classified as street_food', async () => {
      mockFetchEach(() =>
        jsonResponse({ places: [at('ff', 'Burger Stop', 'fast_food_restaurant', 40)] }),
      );
      const [place] = await build().provider.searchNearby(
        params({ interests: ['street_food', 'restaurants'] }),
      );
      expect(place).toMatchObject({ category: 'street_food' });
      expect(place.subcategory).toBeUndefined();
    });
  });

  describe('in-memory cache', () => {
    it('answers the same search from memory without calling Google again', async () => {
      const fetchSpy = mockFetchEach(() =>
        jsonResponse({ places: [at('m1', 'City Museum', 'museum', 300)] }),
      );
      const { provider, quota } = build();

      const first = await provider.searchNearby(params());
      const callsAfterFirst = fetchSpy.mock.calls.length;
      const second = await provider.searchNearby(params());

      expect(callsAfterFirst).toBe(2);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(quota.used).toBe(2);
      expect(second).toEqual(first);
    });

    it('calls Google again for a different radius, interests, interest order or place', async () => {
      const fetchSpy = mockFetchEach(() => jsonResponse({ places: [] }));
      const { provider } = build();

      await provider.searchNearby(params());
      await provider.searchNearby(params({ radiusMeters: 3000 }));
      await provider.searchNearby(params({ interests: ['history_sites', 'museums'] }));
      await provider.searchNearby(params({ lat: CENTER.lat + 0.01 }));
      expect(fetchSpy).toHaveBeenCalledTimes(8);
    });

    it(`expires after ${SEARCH_CACHE_TTL_MS / 60000} minutes`, async () => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
      const fetchSpy = mockFetchEach(() => jsonResponse({ places: [] }));
      const { provider } = build();

      await provider.searchNearby(params({ interests: ['museums'] }));
      jest.advanceTimersByTime(SEARCH_CACHE_TTL_MS - 1000);
      await provider.searchNearby(params({ interests: ['museums'] }));
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(2000);
      await provider.searchNearby(params({ interests: ['museums'] }));
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('counts every real request against the daily cap', async () => {
    mockFetchEach(() => jsonResponse({ places: [] }));
    const { provider, quota } = build();
    await provider.searchNearby(params({ interests: ['restaurants', 'museums'] }));
    expect(quota.used).toBe(2);
    await provider.searchNearby(params({ interests: ['restaurants', 'museums'], cuisines: true }));
    expect(quota.used).toBe(2 + CUISINE_REQUESTS);
  });

  it(`runs at most ${SEARCH_CONCURRENCY} requests at the same time`, async () => {
    let inFlight = 0;
    let peak = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setImmediate(resolve));
      inFlight--;
      return jsonResponse({ places: [] });
    });
    await build().provider.searchNearby(params({ interests: ['restaurants'], cuisines: true }));
    expect(peak).toBe(SEARCH_CONCURRENCY);
  });

  describe('partial failures', () => {
    it('returns what succeeded when one request fails', async () => {
      mockFetchEach((init) => {
        const body = JSON.parse(String(init.body)) as { includedTypes: string[] };
        return body.includedTypes[0] === 'museum'
          ? jsonResponse({ error: 'boom' }, 500)
          : jsonResponse({ places: [at('h1', 'Town Gate', 'historical_landmark', 50)] });
      });
      const places = await build().provider.searchNearby(params());
      expect(places.map((p) => p.id)).toEqual(['h1']);
    });

    it('does not cache an incomplete answer', async () => {
      let failMuseum = true;
      const fetchSpy = mockFetchEach((init) => {
        const body = JSON.parse(String(init.body)) as { includedTypes: string[] };
        if (body.includedTypes[0] === 'museum' && failMuseum) {
          failMuseum = false;
          return jsonResponse({}, 500);
        }
        return jsonResponse({ places: [] });
      });
      const { provider } = build();
      await provider.searchNearby(params());
      await provider.searchNearby(params());
      await provider.searchNearby(params());
      // 2 (one failed) + 2 (complete, now cached) + 0.
      expect(fetchSpy).toHaveBeenCalledTimes(4);
    });

    it('fails with the upstream error when every request fails', async () => {
      mockFetchEach(() => jsonResponse({}, 500));
      await expect(build().provider.searchNearby(params())).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('returns what it got before the daily cap ran out, and 503 when nothing got through', async () => {
      mockFetchEach(() =>
        jsonResponse({ places: [at('h1', 'Town Gate', 'historical_landmark', 50)] }),
      );
      const one = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
      await expect(one.provider.searchNearby(params())).resolves.toHaveLength(1);
      await expect(one.provider.searchNearby(params({ radiusMeters: 999 }))).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
    });
  });
});
