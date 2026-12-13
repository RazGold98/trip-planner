import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { TRIP_INTERESTS, TRIP_PURPOSES } from '../src/trips/trip-options';
import { UsersService } from '../src/users/users.service';
import { createTestApp, FAKE_GEOCODE_RESULT, TestApp } from './utils/test-app';

/**
 * Requirements for trips.
 *
 * Contract:
 *  - All /trips endpoints require "Authorization: Bearer <token>".
 *  - GET  /trips/options -> 200 { purposes, interests }
 *  - POST /trips         -> 201 trip (userId always comes from the token)
 *  - GET  /trips         -> 200 my trips only, newest first
 *  - GET  /trips/:id     -> 200 my trip | 404 (not found OR not mine, same body) | 400 bad id
 */
describe('Trips (e2e)', () => {
  let t: TestApp;
  let connection: Connection;

  type TestUser = { id: string; auth: string };
  let userA: TestUser;
  let userB: TestUser;

  const http = () => request(t.app.getHttpServer());

  const validTrip = (overrides: Record<string, unknown> = {}) => ({
    destinationCity: 'Rome',
    destinationCountry: 'Italy',
    hotelName: 'Hotel Artemide',
    hotelAddress: 'Via Nazionale 22',
    lat: 41.9009,
    lng: 12.4946,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    purposes: ['food', 'culture'],
    interests: ['museums', 'street_food'],
    notes: 'First trip',
    ...overrides,
  });

  const createUser = async (email: string): Promise<TestUser> => {
    const user = await t.app.get(UsersService).create(email, 'not-a-real-hash-for-this-test');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    return { id: user.id as string, auth: `Bearer ${token}` };
  };

  const createTrip = (user: TestUser, overrides: Record<string, unknown> = {}) =>
    http().post('/trips').set('Authorization', user.auth).send(validTrip(overrides));

  /** Small pause so trips created one after another get different createdAt values. */
  const tick = () => new Promise((resolve) => setTimeout(resolve, 15));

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

  describe('authentication', () => {
    const someValidId = new Types.ObjectId().toHexString();

    it.each([
      ['GET', '/trips/options'],
      ['POST', '/trips'],
      ['GET', '/trips'],
      ['GET', `/trips/${someValidId}`],
    ])('%s %s returns 401 without a token', async (method, path) => {
      const req = method === 'POST' ? http().post(path).send(validTrip()) : http().get(path);
      await req.expect(401);
    });
  });

  describe('GET /trips/options', () => {
    it('returns the purposes and interests lists', async () => {
      const res = await http().get('/trips/options').set('Authorization', userA.auth).expect(200);
      expect(res.body).toEqual({ purposes: [...TRIP_PURPOSES], interests: [...TRIP_INTERESTS] });
      expect(res.body.purposes).toEqual(expect.arrayContaining(['friends', 'solo']));
    });
  });

  describe('POST /trips', () => {
    it('returns 201 and saves the trip with userId from the token', async () => {
      const res = await createTrip(userA).expect(201);

      expect(res.body).toMatchObject({
        destinationCity: 'Rome',
        destinationCountry: 'Italy',
        hotelName: 'Hotel Artemide',
        purposes: ['food', 'culture'],
        interests: ['museums', 'street_food'],
        userId: userA.id,
      });
      expect(res.body._id).toEqual(expect.any(String));
      expect(res.body.createdAt).toEqual(expect.any(String));

      const stored = await connection
        .collection('trips')
        .findOne({ _id: new Types.ObjectId(res.body._id as string) });
      expect(stored).not.toBeNull();
      expect(stored!.userId.toString()).toBe(userA.id);
      expect(stored!.startDate).toBeInstanceOf(Date);
      expect(stored!.endDate).toBeInstanceOf(Date);
    });

    it('rejects a body that tries to set userId with 400, and saves nothing', async () => {
      await createTrip(userA, { userId: userB.id }).expect(400);
      expect(await connection.collection('trips').countDocuments()).toBe(0);
    });

    it.each([['solo'], ['friends']])(
      'accepts the purpose %s, alone or with others',
      async (who) => {
        const alone = await createTrip(userA, { purposes: [who] }).expect(201);
        expect(alone.body.purposes).toEqual([who]);
        const mixed = await createTrip(userA, { purposes: [who, 'friends_party_trip'] }).expect(
          201,
        );
        expect(mixed.body.purposes).toEqual([who, 'friends_party_trip']);
      },
    );

    it('rejects solo twice (no duplicate purposes)', async () => {
      await createTrip(userA, { purposes: ['solo', 'solo'] }).expect(400);
    });

    it('allows empty interests', async () => {
      await createTrip(userA, { interests: [] }).expect(201);
    });

    it.each([
      ['a blank city', { destinationCity: '   ' }],
      ['a missing hotel name', { hotelName: undefined }],
      ['a non-ISO start date', { startDate: '01/12/2026' }],
      ['an invalid end date', { endDate: '2026-13-45' }],
      ['empty purposes', { purposes: [] }],
      ['an unknown purpose', { purposes: ['skydiving'] }],
      ['an unknown interest', { interests: ['golf'] }],
      ['duplicate interests', { interests: ['clubs', 'clubs'] }],
      ['duplicate purposes', { purposes: ['food', 'food'] }],
      ['notes over 500 characters', { notes: 'x'.repeat(501) }],
      ['a latitude out of range', { lat: 120 }],
    ])('rejects %s with 400', async (_label, overrides) => {
      await createTrip(userA, overrides).expect(400);
    });

    it('accepts notes of exactly 500 characters', async () => {
      await createTrip(userA, { notes: 'x'.repeat(500) }).expect(201);
    });

    it('rejects endDate before startDate with 400', async () => {
      await createTrip(userA, { startDate: '2026-12-05', endDate: '2026-12-01' }).expect(400);
    });

    it('accepts endDate equal to startDate (one-day trip) with 201', async () => {
      await createTrip(userA, { startDate: '2026-12-05', endDate: '2026-12-05' }).expect(201);
    });
  });

  describe('POST /trips location', () => {
    const storedTrip = (id: string) =>
      connection.collection('trips').findOne({ _id: new Types.ObjectId(id) });
    const storedLocation = (tripId: string) =>
      connection.collection('trip_locations').findOne({ tripId: new Types.ObjectId(tripId) });

    it('geocodes a trip without lat/lng and stores the coordinates in TripLocation', async () => {
      const res = await createTrip(userA, { lat: undefined, lng: undefined }).expect(201);

      expect(t.geocoding.calls).toHaveLength(1);
      const location = await storedLocation(res.body._id as string);
      expect(location).toMatchObject({
        lat: FAKE_GEOCODE_RESULT.lat,
        lng: FAKE_GEOCODE_RESULT.lng,
        source: 'geocoding',
      });
    });

    it('does not geocode when lat and lng are both given, and stores them in TripLocation', async () => {
      const res = await createTrip(userA, { lat: 45.4642, lng: 9.19 }).expect(201);

      expect(t.geocoding.calls).toHaveLength(0);
      const location = await storedLocation(res.body._id as string);
      expect(location).toMatchObject({ lat: 45.4642, lng: 9.19, source: 'place_details' });
    });

    it('never persists lat/lng on the Trip document or returns them', async () => {
      const given = await createTrip(userA, { lat: 45.4642, lng: 9.19 }).expect(201);
      const geocoded = await createTrip(userA, { lat: undefined, lng: undefined }).expect(201);

      for (const res of [given, geocoded]) {
        expect(res.body).not.toHaveProperty('lat');
        expect(res.body).not.toHaveProperty('lng');
        const stored = await storedTrip(res.body._id as string);
        expect(stored).not.toBeNull();
        expect(stored).not.toHaveProperty('lat');
        expect(stored).not.toHaveProperty('lng');
      }
    });

    it('stores googlePlaceId on the trip and does not geocode when lat and lng are given', async () => {
      const res = await createTrip(userA, {
        googlePlaceId: 'ChIJ_fake-place_id',
        lat: 41.8986,
        lng: 12.4769,
      }).expect(201);

      expect(t.geocoding.calls).toHaveLength(0);
      expect(res.body.googlePlaceId).toBe('ChIJ_fake-place_id');
      const stored = await storedTrip(res.body._id as string);
      expect(stored!.googlePlaceId).toBe('ChIJ_fake-place_id');
      expect(stored).not.toHaveProperty('lat');
      const location = await storedLocation(res.body._id as string);
      expect(location).toMatchObject({ lat: 41.8986, lng: 12.4769, source: 'place_details' });
    });

    it('rejects a googlePlaceId over 300 characters with 400', async () => {
      await createTrip(userA, { googlePlaceId: 'x'.repeat(301) }).expect(400);
    });

    it('saves the trip without a location when geocode returns null', async () => {
      t.geocoding.returnNull();
      const res = await createTrip(userA, { lat: undefined, lng: undefined }).expect(201);

      expect(t.geocoding.calls).toHaveLength(1);
      expect(await storedTrip(res.body._id as string)).not.toBeNull();
      expect(await storedLocation(res.body._id as string)).toBeNull();
    });

    it('still saves the trip without a location when geocode throws', async () => {
      t.geocoding.throwError();
      const res = await createTrip(userA, { lat: undefined, lng: undefined }).expect(201);

      expect(t.geocoding.calls).toHaveLength(1);
      expect(await storedTrip(res.body._id as string)).not.toBeNull();
      expect(await storedLocation(res.body._id as string)).toBeNull();
    });

    it('searches with hotel name, city and country, skipping an empty hotelAddress', async () => {
      await createTrip(userA, { lat: undefined, lng: undefined, hotelAddress: '' }).expect(201);

      expect(t.geocoding.calls).toHaveLength(1);
      const query = t.geocoding.calls[0];
      expect(query).toContain('Hotel Artemide');
      expect(query).toContain('Rome');
      expect(query).toContain('Italy');
      expect(query).toBe('Hotel Artemide, Rome, Italy');
    });
  });

  describe('GET /trips', () => {
    it('returns only my trips, newest first', async () => {
      await createTrip(userA, { destinationCity: 'Rome' }).expect(201);
      await tick();
      await createTrip(userB, { destinationCity: 'Berlin' }).expect(201);
      await tick();
      await createTrip(userA, { destinationCity: 'Paris' }).expect(201);
      await tick();
      await createTrip(userA, { destinationCity: 'Lisbon' }).expect(201);

      const resA = await http().get('/trips').set('Authorization', userA.auth).expect(200);
      expect(resA.body.map((trip: { destinationCity: string }) => trip.destinationCity)).toEqual([
        'Lisbon',
        'Paris',
        'Rome',
      ]);
      for (const trip of resA.body as { userId: string }[]) {
        expect(trip.userId).toBe(userA.id);
      }

      const resB = await http().get('/trips').set('Authorization', userB.auth).expect(200);
      expect(resB.body).toHaveLength(1);
      expect(resB.body[0]).toMatchObject({ destinationCity: 'Berlin', userId: userB.id });
    });

    it('returns an empty array when I have no trips', async () => {
      await createTrip(userA).expect(201);
      const res = await http().get('/trips').set('Authorization', userB.auth).expect(200);
      expect(res.body).toEqual([]);
    });
  });

  describe('GET /trips/:id', () => {
    it('returns my trip with 200', async () => {
      const created = await createTrip(userA).expect(201);
      const res = await http()
        .get(`/trips/${created.body._id}`)
        .set('Authorization', userA.auth)
        .expect(200);
      expect(res.body).toMatchObject({ _id: created.body._id, userId: userA.id });
    });

    it("returns 404 for another user's trip, identical to a trip that does not exist", async () => {
      const tripOfA = await createTrip(userA).expect(201);
      const nonExistentId = new Types.ObjectId().toHexString();

      const othersTrip = await http()
        .get(`/trips/${tripOfA.body._id}`)
        .set('Authorization', userB.auth)
        .expect(404);
      const missingTrip = await http()
        .get(`/trips/${nonExistentId}`)
        .set('Authorization', userB.auth)
        .expect(404);

      expect(othersTrip.body).toEqual(missingTrip.body);
    });

    it.each([
      ['not-an-id', 'not-an-id'],
      ['a 12-character string', 'abcdefghijkl'],
    ])('returns 400 for %s', async (_label, id) => {
      await http().get(`/trips/${id}`).set('Authorization', userA.auth).expect(400);
    });
  });

  describe('PATCH /trips/:id', () => {
    const patch = (user: TestUser, id: string, body: Record<string, unknown>) =>
      http().patch(`/trips/${id}`).set('Authorization', user.auth).send(body);
    const storedLocation = (tripId: string) =>
      connection.collection('trip_locations').findOne({ tripId: new Types.ObjectId(tripId) });

    it('returns 401 without a token', async () => {
      const created = await createTrip(userA).expect(201);
      await http().patch(`/trips/${created.body._id}`).send({ notes: 'x' }).expect(401);
    });

    it('updates only the fields sent and returns the trip', async () => {
      const created = await createTrip(userA).expect(201);
      const res = await patch(userA, created.body._id, {
        notes: 'New notes',
        interests: ['restaurants', 'museums'],
      }).expect(200);

      expect(res.body).toMatchObject({
        _id: created.body._id,
        destinationCity: 'Rome',
        hotelName: 'Hotel Artemide',
        notes: 'New notes',
        interests: ['restaurants', 'museums'],
        userId: userA.id,
      });
      const stored = await connection
        .collection('trips')
        .findOne({ _id: new Types.ObjectId(created.body._id as string) });
      expect(stored).toMatchObject({ notes: 'New notes', hotelName: 'Hotel Artemide' });
    });

    it('changes the purposes to the new solo / friends values', async () => {
      const created = await createTrip(userA).expect(201);
      const res = await patch(userA, created.body._id, { purposes: ['friends', 'food'] }).expect(
        200,
      );
      expect(res.body.purposes).toEqual(['friends', 'food']);
      await patch(userA, created.body._id, { purposes: ['solo', 'skydiving'] }).expect(400);
    });

    it('clears hotelAddress and notes when sent as an empty string', async () => {
      const created = await createTrip(userA).expect(201);
      const res = await patch(userA, created.body._id, { hotelAddress: '', notes: '' }).expect(200);
      expect(res.body).not.toHaveProperty('hotelAddress');
      expect(res.body).not.toHaveProperty('notes');
    });

    it("returns 404 for another user's trip and does not change it", async () => {
      const created = await createTrip(userA).expect(201);
      await patch(userB, created.body._id, { notes: 'hacked' }).expect(404);
      const stored = await connection
        .collection('trips')
        .findOne({ _id: new Types.ObjectId(created.body._id as string) });
      expect(stored!.notes).toBe('First trip');
    });

    it('returns 404 for a trip that does not exist and 400 for a bad id', async () => {
      await patch(userA, new Types.ObjectId().toHexString(), { notes: 'x' }).expect(404);
      await patch(userA, 'not-an-id', { notes: 'x' }).expect(400);
    });

    it.each([
      ['a blank city', { destinationCity: '  ' }],
      ['empty purposes', { purposes: [] }],
      ['an unknown interest', { interests: ['golf'] }],
      ['a userId', { userId: new Types.ObjectId().toHexString() }],
      ['notes over 500 characters', { notes: 'x'.repeat(501) }],
    ])('rejects %s with 400', async (_label, body) => {
      const created = await createTrip(userA).expect(201);
      await patch(userA, created.body._id, body).expect(400);
    });

    it('checks endDate >= startDate against the stored dates', async () => {
      // Stored: 2026-12-01 to 2026-12-05.
      const created = await createTrip(userA).expect(201);
      await patch(userA, created.body._id, { endDate: '2026-11-30' }).expect(400);
      await patch(userA, created.body._id, { startDate: '2026-12-06' }).expect(400);
      await patch(userA, created.body._id, { startDate: '2026-12-05' }).expect(200);
    });

    it('forgets the stored location when the hotel changes', async () => {
      const created = await createTrip(userA).expect(201);
      expect(await storedLocation(created.body._id)).not.toBeNull();

      await patch(userA, created.body._id, { hotelName: 'Another Hotel' }).expect(200);
      expect(await storedLocation(created.body._id)).toBeNull();
    });

    it.each([
      ['hotelAddress', { hotelAddress: 'Via Roma 1' }],
      ['destinationCity', { destinationCity: 'Milan' }],
      ['destinationCountry', { destinationCountry: 'San Marino' }],
      ['googlePlaceId', { googlePlaceId: 'ChIJ_new' }],
    ])('forgets the stored location when %s changes', async (_label, body) => {
      const created = await createTrip(userA).expect(201);
      await patch(userA, created.body._id, body).expect(200);
      expect(await storedLocation(created.body._id)).toBeNull();
    });

    it('keeps the stored location when the hotel fields are sent unchanged or not at all', async () => {
      const created = await createTrip(userA).expect(201);
      await patch(userA, created.body._id, { hotelName: 'Hotel Artemide', notes: 'x' }).expect(200);
      expect(await storedLocation(created.body._id)).toMatchObject({ lat: 41.9009 });
    });

    it('stores the coordinates of a newly picked hotel in TripLocation, not on the trip', async () => {
      const created = await createTrip(userA).expect(201);
      const res = await patch(userA, created.body._id, {
        hotelName: 'Picked Hotel',
        googlePlaceId: 'ChIJ_picked',
        lat: 45.4642,
        lng: 9.19,
      }).expect(200);

      expect(res.body.googlePlaceId).toBe('ChIJ_picked');
      expect(res.body).not.toHaveProperty('lat');
      expect(await storedLocation(created.body._id)).toMatchObject({
        lat: 45.4642,
        lng: 9.19,
        source: 'place_details',
      });
    });
  });

  describe('DELETE /trips/:id', () => {
    const del = (user: TestUser, id: string) =>
      http().delete(`/trips/${id}`).set('Authorization', user.auth);

    it('returns 401 without a token', async () => {
      const created = await createTrip(userA).expect(201);
      await http().delete(`/trips/${created.body._id}`).expect(401);
    });

    it('deletes my trip and its stored location, and returns 204', async () => {
      const created = await createTrip(userA).expect(201);
      const id = new Types.ObjectId(created.body._id as string);
      expect(await connection.collection('trip_locations').countDocuments({ tripId: id })).toBe(1);

      const res = await del(userA, created.body._id).expect(204);
      expect(res.body).toEqual({});
      expect(await connection.collection('trips').countDocuments({ _id: id })).toBe(0);
      expect(await connection.collection('trip_locations').countDocuments({ tripId: id })).toBe(0);
      await http().get(`/trips/${created.body._id}`).set('Authorization', userA.auth).expect(404);
    });

    it("returns 404 for another user's trip and keeps it", async () => {
      const created = await createTrip(userA).expect(201);
      await del(userB, created.body._id).expect(404);
      expect(await connection.collection('trips').countDocuments()).toBe(1);
      expect(await connection.collection('trip_locations').countDocuments()).toBe(1);
    });

    it('returns 404 for a trip that does not exist and 400 for a bad id', async () => {
      await del(userA, new Types.ObjectId().toHexString()).expect(404);
      await del(userA, 'not-an-id').expect(400);
    });
  });

  describe('legacy interests', () => {
    it('accepts fine_dining from old clients and stores it as restaurants', async () => {
      const res = await createTrip(userA, { interests: ['fine_dining', 'restaurants'] }).expect(
        201,
      );
      expect(res.body.interests).toEqual(['restaurants']);
    });

    it('returns restaurants for an old trip saved with fine_dining', async () => {
      const created = await createTrip(userA).expect(201);
      // Simulate a trip saved before the change (bypasses the schema enum).
      await connection
        .collection('trips')
        .updateOne(
          { _id: new Types.ObjectId(created.body._id as string) },
          { $set: { interests: ['fine_dining', 'museums'] } },
        );

      const one = await http()
        .get(`/trips/${created.body._id}`)
        .set('Authorization', userA.auth)
        .expect(200);
      expect(one.body.interests).toEqual(['restaurants', 'museums']);
      const list = await http().get('/trips').set('Authorization', userA.auth).expect(200);
      expect(list.body[0].interests).toEqual(['restaurants', 'museums']);
    });
  });

  describe('destination time zone (offline, from coordinates)', () => {
    const amsterdam = {
      destinationPlaceId: 'ChIJVXealLU_xkcRja_At0z9AGY',
      destinationCityHe: 'אמסטרדם',
      destinationCountryHe: 'הולנד',
      destinationLat: 52.3676,
      destinationLng: 4.9041,
      lat: 52.37,
      lng: 4.89,
    };
    const tokyo = {
      destinationPlaceId: 'ChIJ51cu8IcbXWARiRtXIothAS4',
      destinationCityHe: 'טוקיו',
      destinationCountryHe: 'יפן',
      destinationLat: 35.6762,
      destinationLng: 139.6503,
    };
    const stored = async (id: string) =>
      connection.collection('trips').findOne({ _id: new Types.ObjectId(id) });

    it('stores the zone of the picked city on create', async () => {
      const res = await createTrip(userA, amsterdam).expect(201);
      expect(res.body.destinationTimeZone).toBe('Europe/Amsterdam');
      expect((await stored(res.body._id))?.destinationTimeZone).toBe('Europe/Amsterdam');
    });

    it("a typed city without a pick: the zone from the hotel's coordinates", async () => {
      const res = await createTrip(userA).expect(201);
      expect(res.body.destinationTimeZone).toBe('Europe/Rome');
    });

    it('no coordinates at all: no zone (the bot uses the default)', async () => {
      t.geocoding.returnNull();
      const res = await createTrip(userA, { lat: undefined, lng: undefined }).expect(201);
      expect(res.body.destinationTimeZone).toBeUndefined();
    });

    it('a new city changes the zone; clearing the city removes it', async () => {
      const created = await createTrip(userA, amsterdam).expect(201);
      const id = created.body._id as string;
      const moved = await http()
        .patch(`/trips/${id}`)
        .set('Authorization', userA.auth)
        .send({ destinationCity: 'Tokyo', ...tokyo })
        .expect(200);
      expect(moved.body.destinationTimeZone).toBe('Asia/Tokyo');
      const cleared = await http()
        .patch(`/trips/${id}`)
        .set('Authorization', userA.auth)
        .send({ destinationCity: 'Somewhere', destinationPlaceId: null })
        .expect(200);
      expect(cleared.body.destinationTimeZone).toBeUndefined();
      expect(await stored(id)).not.toHaveProperty('destinationTimeZone');
    });

    it('the client cannot set the zone itself (400)', async () => {
      await createTrip(userA, { destinationTimeZone: 'Asia/Tokyo' }).expect(400);
    });

    it('the schema refuses a zone that is not a real IANA zone', async () => {
      const created = await createTrip(userA, amsterdam).expect(201);
      const Trip = connection.model('Trip');
      await expect(
        Trip.updateOne(
          { _id: created.body._id },
          { $set: { destinationTimeZone: 'Mars/Olympus_Mons' } },
          { runValidators: true },
        ),
      ).rejects.toThrow(/IANA/);
    });

    it('an old trip without a zone gets it on the next load while its city coordinates are kept', async () => {
      const created = await createTrip(userA, amsterdam).expect(201);
      const id = created.body._id as string;
      await connection
        .collection('trips')
        .updateOne({ _id: new Types.ObjectId(id) }, { $unset: { destinationTimeZone: '' } });
      const one = await http().get(`/trips/${id}`).set('Authorization', userA.auth).expect(200);
      expect(one.body.destinationTimeZone).toBe('Europe/Amsterdam');
      expect((await stored(id))?.destinationTimeZone).toBe('Europe/Amsterdam');
    });

    it('an old trip whose coordinates expired stays without a zone', async () => {
      const created = await createTrip(userA, amsterdam).expect(201);
      const id = created.body._id as string;
      await connection.collection('trips').updateOne(
        { _id: new Types.ObjectId(id) },
        {
          $unset: { destinationTimeZone: '' },
          $set: { destinationLocationExpiresAt: new Date(Date.now() - 1000) },
        },
      );
      const list = await http().get('/trips').set('Authorization', userA.auth).expect(200);
      expect(list.body[0].destinationTimeZone).toBeUndefined();
      expect(await stored(id)).not.toHaveProperty('destinationTimeZone');
    });
  });
});
