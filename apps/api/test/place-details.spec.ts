import { Logger } from '@nestjs/common';
import { validateEnv } from '../src/config/env.validation';
import { GoogleApiClient } from '../src/places/google-api.client';
import { GoogleQuotaService } from '../src/places/google-quota.service';
import {
  DETAILS_FIELD_MASK,
  GooglePlaceDetailsSource,
  NO_DETAILS_MESSAGE,
  PlaceDetailsService,
  THUMBNAIL_FIELD_MASK,
} from '../src/places/place-details.service';
import {
  DEFAULT_GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY,
  DEFAULT_GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY,
  DEFAULT_GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY,
  readPlacesConfig,
} from '../src/places/places.config';
import {
  fetchCall,
  jsonResponse,
  mockFetch,
  stubConfig,
  TEST_GOOGLE_KEY,
} from './utils/google-test-helpers';

const PHOTO = (i: number, extra: Record<string, unknown> = {}) => ({
  name: `places/ChIJ1/photos/ref${i}`,
  widthPx: 1600,
  heightPx: 1200,
  authorAttributions: [{ displayName: `Author ${i}`, uri: `https://maps.google.com/contrib/${i}` }],
  ...extra,
});

const DETAILS = {
  editorialSummary: { text: 'מוזיאון לאמנות מודרנית.', languageCode: 'he' },
  regularOpeningHours: {
    weekdayDescriptions: ['יום שני: 9:00–18:00', 'יום שלישי: 9:00–18:00'],
    periods: [{ open: { day: 1, hour: 9, minute: 0 }, close: { day: 1, hour: 18, minute: 0 } }],
  },
  utcOffsetMinutes: 60,
  websiteUri: 'https://museum.example.org/',
  internationalPhoneNumber: '+39 06 1234 5678',
  rating: 4.6,
  userRatingCount: 1284,
  googleMapsUri: 'https://maps.google.com/?cid=123',
  photos: [PHOTO(0), PHOTO(1), PHOTO(2), PHOTO(3), PHOTO(4)],
};

function build(env: Record<string, string> = {}) {
  const config = stubConfig({
    PLACES_PROVIDER: 'google',
    GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
    ...env,
  });
  const quota = new GoogleQuotaService(config);
  const source = new GooglePlaceDetailsSource(new GoogleApiClient(config, quota), config);
  return { source, quota, service: new PlaceDetailsService(source) };
}

describe('PlaceDetailsService with Google (unit, mocked fetch)', () => {
  let logs: jest.SpyInstance[];
  beforeEach(() => {
    logs = (['log', 'warn', 'error', 'debug'] as const).map((m) =>
      jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined),
    );
  });
  afterEach(() => {
    // The API key never appears in any log line.
    expect(logs.flatMap((s) => s.mock.calls.flat().map(String)).join('\n')).not.toContain(
      TEST_GOOGLE_KEY,
    );
    jest.restoreAllMocks();
  });

  it('asks Place Details for exactly the expected fields, in Hebrew, with the key in a header', async () => {
    const spy = mockFetch(jsonResponse(DETAILS));
    await build().service.getDetails('ChIJ1');
    const { url, init } = fetchCall(spy);
    expect(url.toString()).toBe('https://places.googleapis.com/v1/places/ChIJ1?languageCode=he');
    expect((init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
      'editorialSummary,regularOpeningHours,utcOffsetMinutes,websiteUri,internationalPhoneNumber,rating,userRatingCount,googleMapsUri,photos',
    );
    expect(DETAILS_FIELD_MASK.split(',')).toHaveLength(9);
    expect(url.searchParams.has('key')).toBe(false);
  });

  it('returns the browser shape: up to 4 photos with attributions, no photo names, no key', async () => {
    mockFetch(jsonResponse(DETAILS));
    const result = await build().service.getDetails('ChIJ1');
    expect(result).toEqual({
      available: true,
      summary: 'מוזיאון לאמנות מודרנית.',
      weekdayDescriptions: DETAILS.regularOpeningHours.weekdayDescriptions,
      periods: DETAILS.regularOpeningHours.periods,
      utcOffsetMinutes: 60,
      websiteUri: 'https://museum.example.org/',
      phone: '+39 06 1234 5678',
      rating: 4.6,
      ratingCount: 1284,
      googleMapsUri: 'https://maps.google.com/?cid=123',
      photos: [0, 1, 2, 3].map((index) => ({
        index,
        widthPx: 1600,
        heightPx: 1200,
        attributions: [
          { displayName: `Author ${index}`, uri: `https://maps.google.com/contrib/${index}` },
        ],
      })),
    });
    const text = JSON.stringify(result);
    expect(text).not.toContain('places/ChIJ1/photos');
    expect(text).not.toContain(TEST_GOOGLE_KEY);
  });

  it('works without photos and other optional fields', async () => {
    mockFetch(jsonResponse({ rating: 4.1 }));
    await expect(build().service.getDetails('ChIJ1')).resolves.toEqual({
      available: true,
      rating: 4.1,
    });
  });

  it('says NOT_AVAILABLE for an empty answer or a Google failure, and does not cache failures', async () => {
    mockFetch(jsonResponse({}), jsonResponse({}, 500), jsonResponse(DETAILS));
    const { service } = build();
    await expect(service.getDetails('ChIJ1')).resolves.toEqual({
      available: false,
      reason: 'NOT_AVAILABLE',
      message: NO_DETAILS_MESSAGE,
    });
    await expect(service.getDetails('ChIJ2')).resolves.toMatchObject({ reason: 'NOT_AVAILABLE' });
    await expect(service.getDetails('ChIJ2')).resolves.toMatchObject({ available: true });
  });

  it('answers a repeated click from the 10-minute cache (no second Google call)', async () => {
    const spy = mockFetch(jsonResponse(DETAILS));
    const { service } = build();
    await service.getDetails('ChIJ1');
    await expect(service.getDetails('ChIJ1')).resolves.toMatchObject({ available: true });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('stops at the details cap (DAILY_LIMIT, no request), also when the shared cap is used up', async () => {
    const spy = mockFetch(jsonResponse(DETAILS));
    const { service } = build({ GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY: '1' });
    await service.getDetails('ChIJ1');
    await expect(service.getDetails('ChIJ2')).resolves.toMatchObject({ reason: 'DAILY_LIMIT' });
    expect(spy).toHaveBeenCalledTimes(1);

    jest.restoreAllMocks();
    const none = mockFetch();
    const shared = build({ GOOGLE_MAX_REQUESTS_PER_DAY: '1' });
    shared.quota.consume();
    await expect(shared.service.getDetails('ChIJ1')).resolves.toMatchObject({
      reason: 'DAILY_LIMIT',
    });
    expect(none).not.toHaveBeenCalled();
  });

  describe('photos', () => {
    const PHOTO_URI = 'https://lh3.googleusercontent.com/places/abc=s800';

    it('gets a temporary photo address with skipHttpRedirect, max 800px, key only in a header', async () => {
      const spy = mockFetch(
        jsonResponse(DETAILS),
        jsonResponse({ name: 'x', photoUri: PHOTO_URI }),
      );
      const { service } = build();
      await service.getDetails('ChIJ1');
      await expect(service.getPhotoUrl('ChIJ1', 2)).resolves.toEqual({ ok: true, url: PHOTO_URI });

      const { url, init } = fetchCall(spy, 1);
      expect(url.pathname).toBe('/v1/places/ChIJ1/photos/ref2/media');
      expect(url.searchParams.get('maxWidthPx')).toBe('800');
      expect(url.searchParams.get('skipHttpRedirect')).toBe('true');
      expect(url.searchParams.has('key')).toBe(false);
      expect((init.headers as Record<string, string>)['X-Goog-Api-Key']).toBe(TEST_GOOGLE_KEY);
    });

    it('is NOT_FOUND without cached details (no Google call) or for a missing index', async () => {
      const spy = mockFetch(jsonResponse({ ...DETAILS, photos: [PHOTO(0)] }));
      const { service } = build();
      await expect(service.getPhotoUrl('ChIJ1', 0)).resolves.toEqual({
        ok: false,
        reason: 'NOT_FOUND',
      });
      expect(spy).not.toHaveBeenCalled();
      await service.getDetails('ChIJ1');
      await expect(service.getPhotoUrl('ChIJ1', 3)).resolves.toEqual({
        ok: false,
        reason: 'NOT_FOUND',
      });
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it('reuses the photo address for a few minutes, and stops at the photo cap', async () => {
      const spy = mockFetch(
        jsonResponse(DETAILS),
        jsonResponse({ photoUri: PHOTO_URI }),
        jsonResponse({ photoUri: PHOTO_URI }),
      );
      const { service } = build({ GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY: '1' });
      await service.getDetails('ChIJ1');
      await service.getPhotoUrl('ChIJ1', 0);
      await expect(service.getPhotoUrl('ChIJ1', 0)).resolves.toMatchObject({ ok: true });
      await expect(service.getPhotoUrl('ChIJ1', 1)).resolves.toEqual({
        ok: false,
        reason: 'DAILY_LIMIT',
      });
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('refuses a photo address that is not on googleusercontent.com', async () => {
      mockFetch(jsonResponse(DETAILS), jsonResponse({ photoUri: 'https://evil.example/p.jpg' }));
      const { service } = build();
      await service.getDetails('ChIJ1');
      await expect(service.getPhotoUrl('ChIJ1', 0)).resolves.toEqual({
        ok: false,
        reason: 'NOT_AVAILABLE',
      });
    });
  });

  describe('timeline thumbnails', () => {
    const PHOTO_URI = 'https://lh3.googleusercontent.com/places/thumb=w240';
    const withThumbnails = (env: Record<string, string> = {}) => {
      const config = stubConfig({
        PLACES_PROVIDER: 'google',
        GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY,
        TIMELINE_PLACE_PHOTOS: 'on',
        ...env,
      });
      const source = new GooglePlaceDetailsSource(
        new GoogleApiClient(config, new GoogleQuotaService(config)),
        config,
      );
      return new PlaceDetailsService(source, config);
    };

    it('is off by default: OFF and no Google call, with or without a config', async () => {
      const spy = mockFetch();
      expect(readPlacesConfig(stubConfig({})).timelinePlacePhotos).toBe(false);
      await expect(build().service.getThumbnail('ChIJ1')).resolves.toEqual({
        available: false,
        reason: 'OFF',
      });
      await expect(
        withThumbnails({ TIMELINE_PLACE_PHOTOS: 'off' }).getThumbnail('ChIJ1'),
      ).resolves.toEqual({ available: false, reason: 'OFF' });
      expect(spy).not.toHaveBeenCalled();
    });

    it('asks for the photos field only (Essentials IDs Only), then a 240px image', async () => {
      const spy = mockFetch(
        jsonResponse({ photos: [PHOTO(0), PHOTO(1)] }),
        jsonResponse({ photoUri: PHOTO_URI }),
      );
      await expect(withThumbnails().getThumbnail('ChIJ1')).resolves.toEqual({
        available: true,
        source: 'google',
        url: PHOTO_URI,
        attributions: [{ displayName: 'Author 0', uri: 'https://maps.google.com/contrib/0' }],
      });
      const details = fetchCall(spy, 0);
      expect(details.url.toString()).toBe('https://places.googleapis.com/v1/places/ChIJ1');
      expect((details.init.headers as Record<string, string>)['X-Goog-FieldMask']).toBe(
        THUMBNAIL_FIELD_MASK,
      );
      expect(THUMBNAIL_FIELD_MASK).toBe('photos');
      const media = fetchCall(spy, 1);
      expect(media.url.pathname).toBe('/v1/places/ChIJ1/photos/ref0/media');
      expect(media.url.searchParams.get('maxWidthPx')).toBe('240');
      expect(media.url.searchParams.get('skipHttpRedirect')).toBe('true');
      expect(media.url.searchParams.has('key')).toBe(false);
    });

    it('keeps the answer a few minutes (no second call), and NONE for a place without photos', async () => {
      const spy = mockFetch(
        jsonResponse({ photos: [PHOTO(0)] }),
        jsonResponse({ photoUri: PHOTO_URI }),
        jsonResponse({}),
      );
      const service = withThumbnails();
      await service.getThumbnail('ChIJ1');
      await expect(service.getThumbnail('ChIJ1')).resolves.toMatchObject({ available: true });
      await expect(service.getThumbnail('ChIJ2')).resolves.toEqual({
        available: false,
        reason: 'NONE',
      });
      await expect(service.getThumbnail('ChIJ2')).resolves.toMatchObject({ reason: 'NONE' });
      expect(spy).toHaveBeenCalledTimes(3);
    });

    it('stops at its own daily cap and is NOT_AVAILABLE (not cached) on a failure', async () => {
      const spy = mockFetch(jsonResponse({}, 500), jsonResponse({}));
      const service = withThumbnails({ GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY: '2' });
      await expect(service.getThumbnail('ChIJ1')).resolves.toEqual({
        available: false,
        reason: 'NOT_AVAILABLE',
      });
      await expect(service.getThumbnail('ChIJ1')).resolves.toMatchObject({ reason: 'NONE' });
      await expect(service.getThumbnail('ChIJ3')).resolves.toEqual({
        available: false,
        reason: 'DAILY_LIMIT',
      });
      expect(spy).toHaveBeenCalledTimes(2);
    });

    it('defaults to 30 thumbnails a day', () => {
      expect(readPlacesConfig(stubConfig({})).googleThumbnailsMaxRequestsPerDay).toBe(
        DEFAULT_GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY,
      );
      expect(DEFAULT_GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY).toBe(30);
    });

    it('accepts only "off" or "on" for TIMELINE_PLACE_PHOTOS', () => {
      const base = { MONGODB_URI: 'mongodb://localhost/x', JWT_SECRET: 'x' };
      expect(() => validateEnv({ ...base, TIMELINE_PLACE_PHOTOS: 'on' })).not.toThrow();
      expect(() => validateEnv({ ...base, TIMELINE_PLACE_PHOTOS: 'yes' })).toThrow(
        'TIMELINE_PLACE_PHOTOS must be "off" or "on".',
      );
      expect(() => validateEnv({ ...base, GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY: '0' })).toThrow();
    });
  });

  describe('config', () => {
    it('defaults: 30 details and 80 photos a day', () => {
      const settings = readPlacesConfig(stubConfig({}));
      expect(settings.googleDetailsMaxRequestsPerDay).toBe(
        DEFAULT_GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY,
      );
      expect(DEFAULT_GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY).toBe(30);
      expect(settings.googlePhotosMaxRequestsPerDay).toBe(
        DEFAULT_GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY,
      );
      expect(DEFAULT_GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY).toBe(80);
    });

    it('still honors the old GOOGLE_HOURS_MAX_REQUESTS_PER_DAY, the new name wins', () => {
      expect(
        readPlacesConfig(stubConfig({ GOOGLE_HOURS_MAX_REQUESTS_PER_DAY: '7' }))
          .googleDetailsMaxRequestsPerDay,
      ).toBe(7);
      expect(
        readPlacesConfig(
          stubConfig({
            GOOGLE_HOURS_MAX_REQUESTS_PER_DAY: '7',
            GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY: '12',
          }),
        ).googleDetailsMaxRequestsPerDay,
      ).toBe(12);
    });

    it.each([
      'GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY',
      'GOOGLE_HOURS_MAX_REQUESTS_PER_DAY',
      'GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY',
    ])('validates %s', (key) => {
      const base = { MONGODB_URI: 'm', JWT_SECRET: 'x' };
      expect(() => validateEnv({ ...base, [key]: '5' })).not.toThrow();
      expect(() => validateEnv({ ...base, [key]: '0' })).toThrow(new RegExp(key));
    });
  });
});
