import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * Requirements for GET /trips/:id/places (fake provider).
 *
 * Contract:
 *  - Owner only: 401 without token, 404 for someone else's trip.
 *  - 400 "Trip has no coordinates yet" when no TripLocation is stored and none can be resolved.
 *  - Query: radiusMeters (int, 100-20000, default 3000), limit (int, 1-50, default 20).
 *  - Results: filtered by the trip's interests (empty = all), within radius,
 *    sorted by distanceMeters ascending, at most `limit` items.
 */
describe('Places (e2e)', () => {
  let t: TestApp;
  let connection: Connection;

  type TestUser = { id: string; auth: string };
  let userA: TestUser;
  let userB: TestUser;

  const http = () => request(t.app.getHttpServer());

  const createUser = async (email: string): Promise<TestUser> => {
    const user = await t.app.get(UsersService).create(email, 'not-a-real-hash-for-this-test');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    return { id: user.id as string, auth: `Bearer ${token}` };
  };

  /** Creates a trip for `user` (its TripLocation at FAKE_CENTER by default) and returns its id. */
  const createTrip = async (
    user: TestUser,
    overrides: Record<string, unknown> = {},
  ): Promise<string> => {
    const res = await http()
      .post('/trips')
      .set('Authorization', user.auth)
      .send({
        destinationCity: 'Rome',
        destinationCountry: 'Italy',
        hotelName: 'Test Hotel',
        lat: FAKE_CENTER.lat,
        lng: FAKE_CENTER.lng,
        startDate: '2026-12-01',
        endDate: '2026-12-05',
        purposes: ['culture'],
        interests: [],
        ...overrides,
      })
      .expect(201);
    return res.body._id as string;
  };

  const getPlaces = (user: TestUser, tripId: string, query: Record<string, string | number> = {}) =>
    http().get(`/trips/${tripId}/places`).query(query).set('Authorization', user.auth);

  const distances = (places: Place[]) => places.map((p) => p.distanceMeters);

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
  });

  beforeEach(async () => {
    t.geocoding.reset();
    t.hotels.reset();
    userA = await createUser('a@example.com');
    userB = await createUser('b@example.com');
  });

  afterEach(async () => {
    await connection.collection('trips').deleteMany({});
    await connection.collection('trip_locations').deleteMany({});
    await connection.collection('users').deleteMany({});
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('access', () => {
    it('returns 401 without a token', async () => {
      const tripId = await createTrip(userA);
      await http().get(`/trips/${tripId}/places`).expect(401);
    });

    it("returns 404 for another user's trip", async () => {
      const tripId = await createTrip(userA);
      await getPlaces(userB, tripId).expect(404);
    });

    it('returns 400 for an invalid trip id', async () => {
      await getPlaces(userA, 'not-an-id').expect(400);
    });

    it('returns 400 when the trip has no coordinates (geocoding found nothing)', async () => {
      // No lat/lng in the body and the geocoder finds nothing, so the trip is saved without coordinates.
      t.geocoding.returnNull();
      const tripId = await createTrip(userA, { lat: undefined, lng: undefined });
      const res = await getPlaces(userA, tripId).expect(400);
      expect(res.body.message).toBe('Trip has no coordinates yet');
    });

    it('resolves and stores the location when none is stored (e.g. after it expired)', async () => {
      const tripId = await createTrip(userA);
      await connection.collection('trip_locations').deleteMany({});

      await getPlaces(userA, tripId).expect(200);
      expect(t.geocoding.calls).toHaveLength(1);
      expect(await connection.collection('trip_locations').countDocuments()).toBe(1);
    });
  });

  describe('results', () => {
    it('returns 200 with results sorted by distance ascending, within the default radius', async () => {
      const tripId = await createTrip(userA);
      const res = await getPlaces(userA, tripId).expect(200);
      const places = res.body.places as Place[];

      expect(places.length).toBeGreaterThan(1);
      const d = distances(places);
      expect(d).toEqual([...d].sort((a, b) => a - b));
      expect(Math.max(...d)).toBeLessThanOrEqual(3000);
    });

    it("returns the hotel's stored position as origin (for the day map)", async () => {
      const tripId = await createTrip(userA);
      const res = await getPlaces(userA, tripId).expect(200);
      expect(res.body.origin).toEqual({ lat: FAKE_CENTER.lat, lng: FAKE_CENTER.lng });
    });

    it('marks every item as source "fake" and verified false, with the expected shape', async () => {
      const tripId = await createTrip(userA);
      const res = await getPlaces(userA, tripId, { radiusMeters: 20000, limit: 50 }).expect(200);

      for (const place of res.body.places as Place[]) {
        expect(place).toMatchObject({
          id: expect.any(String),
          name: expect.any(String),
          category: expect.any(String),
          lat: expect.any(Number),
          lng: expect.any(Number),
          distanceMeters: expect.any(Number),
          source: 'fake',
          verified: false,
        });
      }
    });

    it("filters by the trip's interests", async () => {
      const interests = ['museums', 'street_food', 'nightlife'];
      const tripId = await createTrip(userA, { interests });
      const res = await getPlaces(userA, tripId, { radiusMeters: 20000 }).expect(200);
      const places = res.body.places as Place[];

      expect(places.length).toBeGreaterThan(0);
      for (const place of places) {
        expect(interests).toContain(place.category);
      }
    });

    it('returns restaurants for the "restaurants" interest', async () => {
      const tripId = await createTrip(userA, { interests: ['restaurants'] });
      const res = await getPlaces(userA, tripId, { radiusMeters: 20000 }).expect(200);
      const places = res.body.places as Place[];

      expect(places.length).toBeGreaterThan(0);
      expect(places.every((p) => p.category === 'restaurants')).toBe(true);
    });

    it('with cuisines=true returns only restaurants, and nothing for a trip without them', async () => {
      const withRestaurants = await createTrip(userA, { interests: ['museums', 'restaurants'] });
      const res = await getPlaces(userA, withRestaurants, {
        radiusMeters: 20000,
        cuisines: 'true',
      }).expect(200);
      const places = res.body.places as Place[];
      expect(places.length).toBeGreaterThan(0);
      expect(places.every((p) => p.category === 'restaurants')).toBe(true);
      expect(places.some((p) => p.subcategory)).toBe(true);

      const museumsOnly = await createTrip(userA, { interests: ['museums'] });
      const none = await getPlaces(userA, museumsOnly, { cuisines: 'true' }).expect(200);
      expect(none.body.places).toEqual([]);
    });

    it('returns all categories when the trip has no interests', async () => {
      const tripId = await createTrip(userA, { interests: [] });
      const res = await getPlaces(userA, tripId, { radiusMeters: 20000, limit: 50 }).expect(200);
      const categories = new Set((res.body.places as Place[]).map((p) => p.category));
      expect(categories.size).toBeGreaterThan(5);
    });

    it('applies limit', async () => {
      const tripId = await createTrip(userA);
      const res = await getPlaces(userA, tripId, { radiusMeters: 20000, limit: 3 }).expect(200);
      const places = res.body.places as Place[];

      expect(places).toHaveLength(3);
      // The 3 nearest, i.e. the start of the full sorted list.
      const all = await getPlaces(userA, tripId, { radiusMeters: 20000, limit: 50 }).expect(200);
      expect(places.map((p) => p.id)).toEqual(
        (all.body.places as Place[]).slice(0, 3).map((p) => p.id),
      );
    });

    it('applies radius: a smaller radius returns fewer places, all within it', async () => {
      const tripId = await createTrip(userA);
      const small = await getPlaces(userA, tripId, { radiusMeters: 500, limit: 50 }).expect(200);
      const large = await getPlaces(userA, tripId, { radiusMeters: 20000, limit: 50 }).expect(200);

      expect((small.body.places as Place[]).length).toBeGreaterThan(0);
      expect((small.body.places as Place[]).length).toBeLessThan(
        (large.body.places as Place[]).length,
      );
      expect(Math.max(...distances(small.body.places as Place[]))).toBeLessThanOrEqual(500);
      expect(Math.max(...distances(large.body.places as Place[]))).toBeLessThanOrEqual(20000);
    });

    it('measures distance from the trip location, not from a fixed point', async () => {
      // A trip ~10 km away from the fake data: nothing within 1 km.
      const tripId = await createTrip(userA, { lat: FAKE_CENTER.lat + 0.09, lng: FAKE_CENTER.lng });
      const res = await getPlaces(userA, tripId, { radiusMeters: 1000 }).expect(200);
      expect(res.body.places).toEqual([]);
    });
  });

  describe('query validation', () => {
    it.each([
      ['radiusMeters below 100', { radiusMeters: 99 }],
      ['radiusMeters above 20000', { radiusMeters: 20001 }],
      ['radiusMeters not an integer', { radiusMeters: '150.5' }],
      ['radiusMeters not a number', { radiusMeters: 'far' }],
      ['limit 0', { limit: 0 }],
      ['limit above 200', { limit: 201 }],
      ['cuisines not a boolean', { cuisines: 'yes' }],
      ['limit not a number', { limit: 'many' }],
      ['an unknown query param', { foo: 'bar' }],
    ])('returns 400 for %s', async (_label, query) => {
      const tripId = await createTrip(userA);
      await getPlaces(userA, tripId, query).expect(400);
    });
  });
});
