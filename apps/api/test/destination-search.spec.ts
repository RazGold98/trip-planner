import { Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import { AUTOCOMPLETE_URL, PLACE_DETAILS_URL } from '../src/places/hotel-autocomplete.service';
import {
  DESTINATION_DETAILS_TTL_MS,
  DESTINATION_SEARCH_LIMIT_MESSAGE,
  DESTINATION_SEARCH_TTL_MS,
  DestinationSearchService,
} from '../src/places/destination-search.service';
import {
  DESTINATION_DETAILS_FIELD_MASK,
  DESTINATION_PRIMARY_TYPES,
  FakeDestinationSearchSource,
  GoogleDestinationSearchSource,
  looseText,
  readAddressComponents,
} from '../src/places/destination-search.source';
import { DetailsLimitReachedError } from '../src/places/place-details.service';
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
  return {
    source: new GoogleDestinationSearchSource(new GoogleApiClient(config, quota), config),
    quota,
  };
};

const prediction = (placeId: string, main: string, secondary?: string) => ({
  placePrediction: {
    placeId,
    structuredFormat: {
      mainText: { text: main },
      ...(secondary === undefined ? {} : { secondaryText: { text: secondary } }),
    },
  },
});

const rioDetails = (city: string, country: string) =>
  jsonResponse({
    id: 'ChIJrio',
    location: { latitude: -22.9068, longitude: -43.1729 },
    addressComponents: [
      { longText: city, shortText: city, types: ['locality', 'political'] },
      { longText: 'RJ', shortText: 'RJ', types: ['administrative_area_level_1'] },
      { longText: country, shortText: 'BR', types: ['country', 'political'] },
    ],
  });

describe('GoogleDestinationSearchSource (unit, mocked fetch)', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('POSTs Autocomplete (New) for cities, in Hebrew, with the session token', async () => {
    const spy = mockFetch(jsonResponse({ suggestions: [] }));
    await build().source.autocomplete('ריו דה זנרו', SESSION);
    const { url, init } = fetchCall(spy);
    expect(url.toString()).toBe(AUTOCOMPLETE_URL);
    expect(url.searchParams.has('key')).toBe(false);
    expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
    expect(JSON.parse(init.body as string)).toEqual({
      input: 'ריו דה זנרו',
      sessionToken: SESSION,
      includedPrimaryTypes: DESTINATION_PRIMARY_TYPES,
      languageCode: 'he',
    });
    expect(DESTINATION_PRIMARY_TYPES).toEqual(['(cities)']);
  });

  it('maps main and secondary text, skips query predictions, and keeps at most 5', async () => {
    mockFetch(
      jsonResponse({
        suggestions: [
          prediction('p1', "ריו דה ז'נרו", 'ברזיל'),
          { queryPrediction: { text: { text: 'ריו' } } },
          prediction('p2', 'ריו', undefined),
          ...['p3', 'p4', 'p5', 'p6'].map((id) => prediction(id, id, 'x')),
        ],
      }),
    );
    const out = await build().source.autocomplete('ריו', SESSION);
    expect(out).toHaveLength(5);
    expect(out[0]).toEqual({ placeId: 'p1', mainText: "ריו דה ז'נרו", secondaryText: 'ברזיל' });
    expect(out[1]).toEqual({ placeId: 'p2', mainText: 'ריו', secondaryText: '' });
  });

  it('asks Place Details for the Essentials fields only, with the language and session token', async () => {
    const spy = mockFetch(rioDetails("ריו דה ז'נרו", 'ברזיל'));
    const details = await build().source.details('ChIJrio', 'he', SESSION);
    const { url, init } = fetchCall(spy);
    expect(url.origin + url.pathname).toBe(`${PLACE_DETAILS_URL}/ChIJrio`);
    expect(url.searchParams.get('languageCode')).toBe('he');
    expect(url.searchParams.get('sessionToken')).toBe(SESSION);
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      DESTINATION_DETAILS_FIELD_MASK,
    );
    expect(DESTINATION_DETAILS_FIELD_MASK).toBe('id,location,addressComponents');
    expect(details).toEqual({
      placeId: 'ChIJrio',
      city: "ריו דה ז'נרו",
      country: 'ברזיל',
      countryCode: 'BR',
      lat: -22.9068,
      lng: -43.1729,
    });
  });

  it('sends no session token on the English request, and null without coordinates', async () => {
    const spy = mockFetch(jsonResponse({ id: 'x' }));
    await expect(build().source.details('x', 'en')).resolves.toBeNull();
    expect(fetchCall(spy).url.searchParams.has('sessionToken')).toBe(false);
  });

  it('stops at GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY, and counts against the shared cap', async () => {
    mockFetch(jsonResponse({ suggestions: [] }), jsonResponse({ suggestions: [] }));
    const { source, quota } = build({ GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY: '2' });
    await source.autocomplete('רומא', SESSION);
    await source.autocomplete('פריז', SESSION);
    await expect(source.autocomplete('בודפשט', SESSION)).rejects.toBeInstanceOf(
      DetailsLimitReachedError,
    );
    expect(quota.used).toBe(2);
  });

  it('defaults the cap to 200', () => {
    expect(build().source.cap.limit).toBe(200);
  });
});

describe('readAddressComponents', () => {
  it('prefers the locality, falls back to postal town and admin areas', () => {
    expect(
      readAddressComponents([
        { longText: 'London', types: ['postal_town'] },
        { longText: 'United Kingdom', shortText: 'gb', types: ['country'] },
      ]),
    ).toEqual({ city: 'London', country: 'United Kingdom', countryCode: 'GB' });
    expect(
      readAddressComponents([{ longText: 'Singapore', shortText: 'SGP', types: ['country'] }]),
    ).toEqual({ city: undefined, country: 'Singapore', countryCode: undefined });
    expect(readAddressComponents(undefined)).toEqual({
      city: undefined,
      country: undefined,
      countryCode: undefined,
    });
  });
});

describe('looseText', () => {
  it('ignores apostrophes, geresh, case and extra spaces', () => {
    expect(looseText("ריו דה ז'נרו")).toBe(looseText('ריו  דה זנרו'));
    expect(looseText('ריו דה ז׳נרו')).toBe('ריו דה זנרו');
    expect(looseText(' Rio De Janeiro ')).toBe('rio de janeiro');
  });
});

describe('DestinationSearchService', () => {
  let fake: FakeDestinationSearchSource;
  let service: DestinationSearchService;
  let now: number;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    fake = new FakeDestinationSearchSource();
    service = new DestinationSearchService(fake);
    now = 1_000_000;
    service.now = () => now;
  });
  afterEach(() => jest.restoreAllMocks());

  it('finds Rio for the typo without the geresh', async () => {
    const out = await service.autocomplete('ריו דה זנרו', SESSION);
    expect(out.map((s) => s.mainText)).toEqual(["ריו דה ז'נרו"]);
  });

  it('answers an identical (loosely equal) search from memory for 10 minutes', async () => {
    await service.autocomplete('רומא', SESSION);
    await service.autocomplete(' רומא ', SESSION);
    expect(fake.autocompleteCalls).toHaveLength(1);
    now += DESTINATION_SEARCH_TTL_MS + 1;
    await service.autocomplete('רומא', SESSION);
    expect(fake.autocompleteCalls).toHaveLength(2);
  });

  it('resolves Hebrew names with the session token and English names without it', async () => {
    const rio = await service.resolve('fake_city_rio', SESSION);
    expect(rio).toEqual({
      placeId: 'fake_city_rio',
      cityHe: "ריו דה ז'נרו",
      cityEn: 'Rio de Janeiro',
      countryHe: 'ברזיל',
      countryEn: 'Brazil',
      countryCode: 'BR',
      lat: -22.9068,
      lng: -43.1729,
    });
    expect(fake.detailsCalls).toEqual([
      { placeId: 'fake_city_rio', language: 'he', sessionToken: SESSION },
      { placeId: 'fake_city_rio', language: 'en', sessionToken: undefined },
    ]);
  });

  it('caches a resolved city for a day (no second Google request)', async () => {
    await service.resolve('fake_city_rome', SESSION);
    await service.resolve('fake_city_rome', SESSION);
    expect(fake.detailsCalls).toHaveLength(2);
    now += DESTINATION_DETAILS_TTL_MS + 1;
    await service.resolve('fake_city_rome', SESSION);
    expect(fake.detailsCalls).toHaveLength(4);
  });

  it('keeps the Hebrew names when the English request fails', async () => {
    const original = fake.details.bind(fake);
    jest.spyOn(fake, 'details').mockImplementation(async (id, language, token) => {
      if (language === 'en') throw new DetailsLimitReachedError();
      return original(id, language, token);
    });
    const paris = await service.resolve('fake_city_paris', SESSION);
    expect(paris.cityHe).toBe('פריז');
    expect(paris.cityEn).toBeUndefined();
    expect(paris.countryEn).toBeUndefined();
  });

  it('answers 404 for an unknown place', async () => {
    await expect(service.resolve('nope', SESSION)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('turns the daily cap into 503 with a message', async () => {
    jest.spyOn(fake, 'autocomplete').mockRejectedValue(new DetailsLimitReachedError());
    await expect(service.autocomplete('רומא', SESSION)).rejects.toEqual(
      new ServiceUnavailableException(DESTINATION_SEARCH_LIMIT_MESSAGE),
    );
  });
});
