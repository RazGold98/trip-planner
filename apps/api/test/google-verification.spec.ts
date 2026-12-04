import { Logger } from '@nestjs/common';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GooglePlacesProvider } from '../src/places/google-places.provider';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import { summarizeFiltered } from '../src/places/place-verification';
import {
  fetchCall,
  jsonResponse,
  mockFetchEach,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const CENTER = { lat: 41.9, lng: 12.5 };

function gp(
  id: string | undefined,
  name: string | undefined,
  status: string | undefined,
  north = 100,
) {
  return {
    ...(id ? { id } : {}),
    ...(name ? { displayName: { text: name } } : {}),
    location: { latitude: CENTER.lat + north / 111_320, longitude: CENTER.lng },
    types: ['museum'],
    primaryType: 'museum',
    ...(status ? { businessStatus: status } : {}),
  };
}

const RESPONSE = {
  places: [
    gp('open', 'Open Museum', 'OPERATIONAL', 100),
    gp('gone', 'Gone Museum', 'CLOSED_PERMANENTLY', 200),
    gp('reno', 'Renovating Museum', 'CLOSED_TEMPORARILY', 300),
    gp('soon', 'Future Museum', 'FUTURE_OPENING', 400),
    gp('nostatus', 'Quiet Museum', undefined, 500),
    gp(undefined, 'No Id Museum', 'OPERATIONAL', 600),
    gp('noname', undefined, 'OPERATIONAL', 700),
    gp('far-closed', 'Far Closed Museum', 'CLOSED_PERMANENTLY', 2500),
  ],
};

function build() {
  const config = stubConfig({ PLACES_PROVIDER: 'google', GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY });
  return new GooglePlacesProvider(
    new GoogleApiClient(config, new GoogleQuotaService(config)),
    config,
  );
}

describe('GooglePlacesProvider verification (unit, mocked Google)', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('asks Google for businessStatus in the same field mask', async () => {
    const spy = mockFetchEach(() => jsonResponse({ places: [] }));
    await build().searchNearbyReport({
      ...CENTER,
      radiusMeters: 1000,
      interests: ['museums'],
      limit: 20,
    });
    const mask = (fetchCall(spy).init.headers as Record<string, string>)['X-Goog-FieldMask'];
    expect(mask.split(',')).toContain('places.businessStatus');
    expect(mask).not.toMatch(/OpeningHours|rating/i);
  });

  it('Nearby Search: returns only the OPERATIONAL place and counts the others by reason', async () => {
    mockFetchEach(() => jsonResponse(RESPONSE));
    const result = await build().searchNearbyReport({
      ...CENTER,
      radiusMeters: 1000,
      interests: ['museums'],
      limit: 20,
    });
    expect(result.places.map((p) => p.id)).toEqual(['open']);
    expect(result.places[0].verified).toBe(true);
    expect(summarizeFiltered(result.filtered)).toEqual({
      total: 6,
      byReason: { closedPermanently: 1, closedTemporarily: 1, unknown: 2, missingData: 2 },
    });
  });

  it('Text Search: the same rule', async () => {
    mockFetchEach(() => jsonResponse(RESPONSE));
    const result = await build().searchTextReport({
      ...CENTER,
      radiusMeters: 1000,
      queries: [{ interest: 'museums', query: 'art museum' }],
      interests: ['museums'],
    });
    expect(result.places.map((p) => p.id)).toEqual(['open']);
    expect(summarizeFiltered(result.filtered).total).toBe(6);
  });

  it('a hidden place does not take a slot of the cap or win a same-name dedupe', async () => {
    mockFetchEach(() =>
      jsonResponse({
        places: [
          gp('closed-copy', 'Twin Museum', 'CLOSED_PERMANENTLY', 50),
          gp('open-copy', 'Twin Museum', 'OPERATIONAL', 60),
          gp('other', 'Other Museum', 'OPERATIONAL', 70),
        ],
      }),
    );
    const result = await build().searchNearbyReport({
      ...CENTER,
      radiusMeters: 1000,
      interests: ['museums'],
      limit: 2,
    });
    expect(result.places.map((p) => p.id)).toEqual(['open-copy', 'other']);
  });

  it('recounts hidden places for another radius from the memory cache (no request)', async () => {
    const spy = mockFetchEach(() => jsonResponse(RESPONSE));
    const provider = build();
    const params = { ...CENTER, interests: ['museums' as const], limit: 20, radiusMeters: 3000 };
    const wide = await provider.searchTextReport({
      ...params,
      queries: [{ interest: 'museums', query: 'museum' }],
    });
    const narrow = await provider.searchTextReport({
      ...params,
      radiusMeters: 250,
      queries: [{ interest: 'museums', query: 'museum' }],
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(summarizeFiltered(wide.filtered).total).toBe(7);
    // Within 250 m: "gone" (200 m) only; "noname"/"no id" have positions farther away.
    expect(summarizeFiltered(narrow.filtered)).toEqual({
      total: 1,
      byReason: { closedPermanently: 1, closedTemporarily: 0, unknown: 0, missingData: 0 },
    });
  });
});
