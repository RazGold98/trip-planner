import { Logger } from '@nestjs/common';
import { TripPlacesMemory } from '../src/descriptions/trip-places.memory';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  GooglePlaceLookupSource,
  LOOKUP_FIELD_MASK,
  type LookedUpPlace,
  PlaceLookupSource,
} from '../src/places/place-lookup.source';
import { readPlacesConfig } from '../src/places/places.config';
import { ScheduleResolveService, toPlace } from '../src/schedule/schedule-resolve.service';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const TRIP = '65f000000000000000000001';
const HOTEL = { lat: 41.9, lng: 12.5 };
const GOOGLE_PLACE = {
  displayName: { text: 'Capitoline Museums' },
  location: { latitude: 41.8933, longitude: 12.4829 },
  primaryType: 'museum',
  types: ['museum', 'tourist_attraction'],
  businessStatus: 'OPERATIONAL',
  googleMapsUri: 'https://maps.google.com/?cid=1',
};

function google(env: Record<string, string> = {}) {
  const config = stubConfig({
    PLACES_PROVIDER: 'google',
    GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    ...env,
  });
  const quota = new GoogleQuotaService(config);
  const source = new GooglePlaceLookupSource(new GoogleApiClient(config, quota), config);
  const memory = new TripPlacesMemory();
  return { quota, source, memory, service: new ScheduleResolveService(source, memory) };
}

describe('Schedule place lookup (unit, mocked Google)', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('asks Place Details for exactly the minimal fields (Pro tier), key in a header', async () => {
    const spy = mockFetch(jsonResponse(GOOGLE_PLACE));
    await google().source.lookup('ChIJ1');
    const { url, init } = fetchCall(spy);
    expect(url.toString()).toBe('https://places.googleapis.com/v1/places/ChIJ1?languageCode=en');
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      'displayName,location,primaryType,types,businessStatus,googleMapsUri',
    );
    expect(LOOKUP_FIELD_MASK.split(',')).toHaveLength(6);
    expect(url.searchParams.has('key')).toBe(false);
  });

  it('maps an OPERATIONAL place to the card shape (category, distance) and remembers it for the trip', async () => {
    mockFetch(jsonResponse(GOOGLE_PLACE));
    const { service, memory } = google();
    const [result] = await service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    expect(result).toEqual({
      placeId: 'ChIJ1',
      place: expect.objectContaining({
        id: 'ChIJ1',
        name: 'Capitoline Museums',
        category: 'museums',
        source: 'google',
        verified: true,
      }),
    });
    expect('place' in result && result.place.distanceMeters).toBeGreaterThan(1000);
    expect(memory.find(TRIP, ['ChIJ1'])).toHaveLength(1);
  });

  it.each(['CLOSED_PERMANENTLY', 'CLOSED_TEMPORARILY', undefined])(
    'returns unavailable for businessStatus %s (verification rule)',
    async (status) => {
      mockFetch(jsonResponse({ ...GOOGLE_PLACE, businessStatus: status }));
      const [result] = await google().service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
      expect(result).toEqual({ placeId: 'ChIJ1', unavailable: true });
    },
  );

  it('uses memory first, then a 10-minute lookup cache (no second Google call)', async () => {
    const spy = mockFetch(jsonResponse(GOOGLE_PLACE));
    const { service, memory } = google();
    await service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    await service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    await service.resolve('65f000000000000000000002', HOTEL, ['museums'], ['ChIJ1']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(memory.find('65f000000000000000000002', ['ChIJ1'])).toHaveLength(1);
  });

  it('stops at GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY (lookupFailed, no request, not cached)', async () => {
    const spy = mockFetch(jsonResponse(GOOGLE_PLACE), jsonResponse(GOOGLE_PLACE));
    const { service } = google({ GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY: '1' });
    await service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    await expect(service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ2'])).resolves.toEqual([
      { placeId: 'ChIJ2', lookupFailed: true },
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('returns lookupFailed (never throws) when Google fails or there is no hotel position', async () => {
    mockFetch(jsonResponse({}, 500));
    const { service } = google();
    await expect(service.resolve(TRIP, HOTEL, [], ['ChIJ1'])).resolves.toEqual([
      { placeId: 'ChIJ1', lookupFailed: true },
    ]);
    await expect(service.resolve(TRIP, null, [], ['ChIJ9'])).resolves.toEqual([
      { placeId: 'ChIJ9', lookupFailed: true },
    ]);
  });

  it('returns lookupFailed at the shared Google cap, and a later lookup can succeed', async () => {
    mockFetch(jsonResponse(GOOGLE_PLACE));
    const { service, quota } = google({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    quota.consume(); // the shared cap is used up by something else
    await expect(service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1'])).resolves.toEqual([
      { placeId: 'ChIJ1', lookupFailed: true },
    ]);
    // Not cached as gone: with a fresh day (new service) the same id resolves.
    mockFetch(jsonResponse(GOOGLE_PLACE));
    const [later] = await google().service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    expect('place' in later).toBe(true);
  });

  it('returns unavailable when Google does not know the place id (404): gone, not a failure', async () => {
    mockFetch(jsonResponse({ error: { status: 'NOT_FOUND' } }, 404));
    await expect(google().service.resolve(TRIP, HOTEL, [], ['ChIJgone'])).resolves.toEqual([
      { placeId: 'ChIJgone', unavailable: true },
    ]);
  });

  it('a failed lookup is not cached: the next resolve asks Google again', async () => {
    const spy = mockFetch(jsonResponse({}, 500), jsonResponse(GOOGLE_PLACE));
    const { service } = google();
    await expect(service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1'])).resolves.toEqual([
      { placeId: 'ChIJ1', lookupFailed: true },
    ]);
    const [second] = await service.resolve(TRIP, HOTEL, ['museums'], ['ChIJ1']);
    expect('place' in second).toBe(true);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('defaults the resolve cap to 40', () => {
    expect(readPlacesConfig(stubConfig({})).googleResolveMaxRequestsPerDay).toBe(40);
  });

  it('toPlace: a category from any interest when the trip interests do not match, else null', () => {
    const found: LookedUpPlace = {
      id: 'x',
      name: 'Bar',
      lat: 41.9,
      lng: 12.5,
      primaryType: 'bar',
      types: ['bar'],
      businessStatus: 'OPERATIONAL',
      source: 'google',
    };
    expect(toPlace(found, HOTEL, ['museums'])?.category).toBe('bars_and_cocktails');
    expect(
      toPlace({ ...found, primaryType: 'hotel', types: ['hotel'] }, HOTEL, ['museums']),
    ).toBeNull();
  });

  it('PlaceLookupSource is an abstract token', () => {
    expect(typeof PlaceLookupSource).toBe('function');
  });
});
