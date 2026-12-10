import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import {
  AUTOCOMPLETE_URL,
  HOTEL_MAX_DISTANCE_METERS,
} from '../src/places/hotel-autocomplete.service';
import { UsersService } from '../src/users/users.service';
import { fetchCall, jsonResponse, mockFetch, TEST_GOOGLE_KEY } from './utils/google-test-helpers';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * Regression: the hotel search must stay around the trip's destination in the REAL flow:
 * the query string as a browser sends it (every value a string), the global
 * ValidationPipe, the controller and the real HotelAutocompleteService. Only Google is
 * mocked, at fetch.
 */
describe('Hotel autocomplete around the destination (e2e, real service, mocked fetch)', () => {
  let t: TestApp;
  let auth: string;

  const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';
  const AMSTERDAM = { lat: 52.37, lng: 4.89 };

  const prediction = (placeId: string, name: string, distanceMeters?: number) => ({
    placePrediction: {
      placeId,
      structuredFormat: { mainText: { text: name }, secondaryText: { text: 'Somewhere' } },
      ...(distanceMeters === undefined ? {} : { distanceMeters }),
    },
  });

  beforeAll(async () => {
    t = await createTestApp(
      { GOOGLE_MAPS_SERVER_KEY: TEST_GOOGLE_KEY },
      { realHotelAutocomplete: true },
    );
    const user = await t.app.get(UsersService).create('area@example.com', 'not-a-real-hash');
    auth = `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await t?.close();
  });

  it('sends locationRestriction and origin to Google and drops hotels beyond the limit', async () => {
    const fetchSpy = mockFetch(
      jsonResponse({
        suggestions: [
          prediction('near', 'Hotel Amsterdam Centrum', 1_500),
          prediction('sf', 'Hotel San Francisco', 8_800_000),
          prediction('berlin', 'Hotel Berlin', 577_000),
          prediction('edge', 'Hotel Haarlem', HOTEL_MAX_DISTANCE_METERS - 1_000),
          // No distance: it cannot be checked, so it must not pass.
          prediction('mexico', 'Hotel Mexico City'),
        ],
      }),
    );

    const res = await request(t.app.getHttpServer())
      .get(
        `/places/hotels/autocomplete?input=ams&lat=${AMSTERDAM.lat}&lng=${AMSTERDAM.lng}` +
          `&sessionToken=${SESSION}&lang=he`,
      )
      .set('Authorization', auth)
      .expect(200);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const { url, init } = fetchCall(fetchSpy);
    expect(url.toString()).toBe(AUTOCOMPLETE_URL);
    const body = JSON.parse(init.body as string);
    expect(body.origin).toEqual({ latitude: AMSTERDAM.lat, longitude: AMSTERDAM.lng });
    const { low, high } = body.locationRestriction.rectangle;
    expect(low.latitude).toBeLessThan(AMSTERDAM.lat);
    expect(high.latitude).toBeGreaterThan(AMSTERDAM.lat);
    expect(low.longitude).toBeLessThan(AMSTERDAM.lng);
    expect(high.longitude).toBeGreaterThan(AMSTERDAM.lng);
    for (const corner of [low, high]) {
      expect(typeof corner.latitude).toBe('number');
      expect(typeof corner.longitude).toBe('number');
    }

    expect((res.body as { placeId: string }[]).map((s) => s.placeId)).toEqual(['near', 'edge']);
  });

  it('keeps the worldwide request when no destination is sent', async () => {
    const fetchSpy = mockFetch(jsonResponse({ suggestions: [prediction('sf', 'Hotel SF')] }));
    await request(t.app.getHttpServer())
      .get(`/places/hotels/autocomplete?input=ams&sessionToken=${SESSION}`)
      .set('Authorization', auth)
      .expect(200);
    const body = JSON.parse(fetchCall(fetchSpy).init.body as string);
    expect(body).not.toHaveProperty('locationRestriction');
    expect(body).not.toHaveProperty('origin');
  });
});
