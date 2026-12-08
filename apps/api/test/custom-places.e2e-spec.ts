import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { CUSTOM_PLACE_UNAVAILABLE_NAME } from '../src/custom-places/custom-places.service';
import { PLACE_SEARCH_TTL_MS, PlaceSearchService } from '../src/custom-places/place-search.service';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { DetailsLimitReachedError } from '../src/places/place-details.service';
import { PlaceLookupSource } from '../src/places/place-lookup.source';
import { FakePlaceSearchSource, PlaceSearchSource } from '../src/places/place-search.source';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** The bank's search box and the places a user adds (fake places, no network). */
describe('Custom places (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let users = 0;

  const http = () => request(t.app.getHttpServer());
  const newUser = async () => {
    users += 1;
    const user = await t.app.get(UsersService).create(`cp${users}@example.com`, 'not-a-hash');
    const id = user.id as string;
    return {
      id,
      auth: `Bearer ${await t.app.get(JwtService).signAsync({ sub: id, email: user.email })}`,
    };
  };
  const newTrip = async (auth: string) =>
    (
      await http()
        .post('/trips')
        .set('Authorization', auth)
        .send({
          destinationCity: 'Rome',
          destinationCountry: 'Italy',
          hotelName: 'Test Hotel',
          lat: FAKE_CENTER.lat,
          lng: FAKE_CENTER.lng,
          startDate: '2026-12-01',
          endDate: '2026-12-03',
          purposes: ['culture'],
          interests: ['museums', 'restaurants', 'coffee_and_cafes'],
        })
        .expect(201)
    ).body._id as string;
  const search = (auth: string, tripId: string, q: string) =>
    http().get(`/trips/${tripId}/places/search`).query({ q }).set('Authorization', auth);
  const add = (auth: string, tripId: string, placeId: string) =>
    http().post(`/trips/${tripId}/custom-places`).set('Authorization', auth).send({ placeId });
  const bank = async (auth: string, tripId: string, radiusMeters = 100) =>
    (
      await http()
        .get(`/trips/${tripId}/places`)
        .query({ radiusMeters, limit: 200 })
        .set('Authorization', auth)
        .expect(200)
    ).body as {
      places: { id: string; name: string; custom?: boolean; nameUnavailable?: boolean }[];
      filteredOut: { total: number; byReason: Record<string, number> };
    };
  const ready = async () => {
    const user = await newUser();
    return { ...user, tripId: await newTrip(user.auth) };
  };
  const source = () => t.app.get(PlaceSearchSource) as FakePlaceSearchSource;

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await t?.close();
  });

  describe('GET /trips/:id/places/search', () => {
    it('validates q: 2 to 80 characters after trimming, no control characters', async () => {
      const { auth, tripId } = await ready();
      for (const q of ['', ' a ', 'x'.repeat(81), 'ab\u0007c']) {
        await search(auth, tripId, q).expect(400);
      }
      await http().get(`/trips/${tripId}/places/search`).set('Authorization', auth).expect(400);
      await search(auth, tripId, `  ${'x'.repeat(80)}  `).expect(200);
    });

    it('needs a login and the trip owner', async () => {
      const { tripId } = await ready();
      const other = await newUser();
      await http().get(`/trips/${tripId}/places/search?q=coffee`).expect(401);
      await search(other.auth, tripId, 'coffee').expect(404);
    });

    it('returns up to 5 results with category, distance, rating, status and flags', async () => {
      const { auth, tripId } = await ready();
      const res = await search(auth, tripId, 'coffee').expect(200);
      expect(res.body).toEqual({
        hidden: 0,
        results: [
          {
            placeId: 'fake-01',
            name: 'Fake Coffee Corner',
            category: 'coffee_and_cafes',
            distanceMeters: 80,
            rating: 4.5,
            status: 'OPERATIONAL',
            operational: true,
            addable: true,
            inBank: false,
          },
        ],
      });
      const many = await search(auth, tripId, 'fake').expect(200);
      expect(many.body.results).toHaveLength(5);
    });

    it('non-operational results are returned disabled with their status (not addable)', async () => {
      const { auth, tripId } = await ready();
      const res = await search(auth, tripId, 'closed museum').expect(200);
      expect(res.body.results).toEqual([
        expect.objectContaining({
          placeId: 'fake-closed-1',
          status: 'CLOSED_PERMANENTLY',
          operational: false,
          addable: false,
          reason: 'NOT_OPERATIONAL',
        }),
      ]);
      const temp = await search(auth, tripId, 'renovating').expect(200);
      expect(temp.body.results[0]).toMatchObject({ status: 'CLOSED_TEMPORARILY', addable: false });
    });

    it('results without id, name or location are dropped and counted; far ones dropped', async () => {
      const { auth, tripId } = await ready();
      const spy = jest.spyOn(source(), 'search').mockResolvedValueOnce([
        { id: 'p-noloc', name: 'No Location', businessStatus: 'OPERATIONAL', source: 'fake' },
        {
          id: 'p-far',
          name: 'Far Away',
          lat: FAKE_CENTER.lat + 1,
          lng: FAKE_CENTER.lng,
          businessStatus: 'OPERATIONAL',
          category: 'museums',
          source: 'fake',
        },
      ]);
      const res = await search(auth, tripId, 'odd places').expect(200);
      spy.mockRestore();
      expect(res.body).toEqual({ results: [], hidden: 1 });
    });

    it('caches 10 minutes by normalized query and hotel location (no second Google request)', async () => {
      const { auth, tripId } = await ready();
      const before = source().calls.length;
      await search(auth, tripId, 'Morning Market').expect(200);
      await search(auth, tripId, '  morning   MARKET ').expect(200);
      expect(source().calls.length - before).toBe(1);
    });

    it('a daily cap answers 503 (the existing "daily limit" shape)', async () => {
      const { auth, tripId } = await ready();
      const spy = jest
        .spyOn(source(), 'search')
        .mockRejectedValueOnce(new DetailsLimitReachedError())
        .mockRejectedValueOnce(new ServiceUnavailableException('Places quota reached for today'));
      const own = await search(auth, tripId, 'cap one').expect(503);
      expect(own.body.message).toBe('Place search limit reached for today');
      await search(auth, tripId, 'cap two').expect(503);
      spy.mockRestore();
    });

    it('allows 10 searches a minute per user', async () => {
      const { auth, tripId } = await ready();
      for (let i = 0; i < 10; i += 1) await search(auth, tripId, `query ${i}`).expect(200);
      await search(auth, tripId, 'query 11').expect(429);
      // Another user is not affected.
      const other = await ready();
      await search(other.auth, other.tripId, 'query 12').expect(200);
    });
  });

  describe('POST and DELETE /trips/:id/custom-places', () => {
    it('adds a place from the search: ids only on the trip, the card comes back with custom: true', async () => {
      const { auth, tripId } = await ready();
      await search(auth, tripId, 'coffee').expect(200);
      const res = await add(auth, tripId, 'fake-01').expect(200);
      expect(res.body).toMatchObject({
        status: 'added',
        place: {
          id: 'fake-01',
          name: 'Fake Coffee Corner',
          custom: true,
          category: 'coffee_and_cafes',
        },
      });
      const trip = await connection
        .collection('trips')
        .findOne({ _id: new Types.ObjectId(tripId) });
      expect(trip?.customPlaces).toHaveLength(1);
      expect(Object.keys(trip?.customPlaces[0]).sort()).toEqual(['createdAt', 'placeId']);
      expect(trip?.customPlaces[0].placeId).toBe('fake-01');
      // Again: no repeat.
      expect((await add(auth, tripId, 'fake-01').expect(200)).body).toEqual({
        status: 'already_added',
      });
      // The next search says it is in the bank.
      const again = await search(auth, tripId, 'coffee corner').expect(200);
      expect(again.body.results[0].inBank).toBe(true);
    });

    it('refuses an id the search did not return to this user for this trip', async () => {
      const { auth, tripId } = await ready();
      const res = await add(auth, tripId, 'fake-01').expect(400);
      expect(res.body.code).toBe('PLACE_NOT_FROM_SEARCH');
      // Another user's search does not count, nor a search for another trip.
      const other = await ready();
      await search(other.auth, other.tripId, 'coffee').expect(200);
      expect((await add(auth, tripId, 'fake-01').expect(400)).body.code).toBe(
        'PLACE_NOT_FROM_SEARCH',
      );
      const secondTrip = await newTrip(auth);
      await search(auth, secondTrip, 'coffee').expect(200);
      expect((await add(auth, tripId, 'fake-01').expect(400)).body.code).toBe(
        'PLACE_NOT_FROM_SEARCH',
      );
      await add(auth, tripId, 'bad id!').expect(400);
      await add(other.auth, tripId, 'fake-01').expect(404);
    });

    it('refuses a place that is not operating (re-checked from the search data)', async () => {
      const { auth, tripId } = await ready();
      await search(auth, tripId, 'closed museum').expect(200);
      const res = await add(auth, tripId, 'fake-closed-1').expect(400);
      expect(res.body.code).toBe('PLACE_NOT_OPERATIONAL');
    });

    it('a place already in the generated bank answers "already in bank"', async () => {
      const { auth, tripId } = await ready();
      await bank(auth, tripId, 3000);
      const res = await search(auth, tripId, 'old coins').expect(200);
      expect(res.body.results[0]).toMatchObject({ placeId: 'fake-03', inBank: true });
      expect((await add(auth, tripId, 'fake-03').expect(200)).body).toEqual({
        status: 'already_in_bank',
      });
    });

    it('at most 50 per trip', async () => {
      const { auth, tripId } = await ready();
      await connection.collection('trips').updateOne(
        { _id: new Types.ObjectId(tripId) },
        {
          $set: {
            customPlaces: Array.from({ length: 50 }, (_, i) => ({
              placeId: `old-${i}`,
              createdAt: new Date(),
            })),
          },
        },
      );
      await search(auth, tripId, 'coffee').expect(200);
      const res = await add(auth, tripId, 'fake-01').expect(409);
      expect(res.body.code).toBe('CUSTOM_PLACES_LIMIT');
    });

    it('removes it; a schedule item with it stays, and the answer says so', async () => {
      const { auth, tripId } = await ready();
      await search(auth, tripId, 'coffee').expect(200);
      await add(auth, tripId, 'fake-01').expect(200);
      await http()
        .put(`/trips/${tripId}/schedule`)
        .set('Authorization', auth)
        .send({ version: 0, items: [{ placeId: 'fake-01', dayIndex: 0, order: 0 }] })
        .expect(200);
      const res = await http()
        .delete(`/trips/${tripId}/custom-places/fake-01`)
        .set('Authorization', auth)
        .expect(200);
      expect(res.body).toEqual({ removed: true, usedInSchedule: true });
      const schedule = await http()
        .get(`/trips/${tripId}/schedule`)
        .set('Authorization', auth)
        .expect(200);
      expect(schedule.body.items.map((i: { placeId: string }) => i.placeId)).toEqual(['fake-01']);
      const again = await http()
        .delete(`/trips/${tripId}/custom-places/fake-01`)
        .set('Authorization', auth)
        .expect(200);
      expect(again.body).toEqual({ removed: false, usedInSchedule: true });
    });
  });

  describe('the bank listing', () => {
    it('merges custom places (any radius) with custom: true; details work for them', async () => {
      const { auth, tripId } = await ready();
      await search(auth, tripId, 'ancient ruins').expect(200);
      await add(auth, tripId, 'fake-05').expect(200);
      // 500 m away: not in the 100 m bank, merged in as the user's own place.
      const { places } = await bank(auth, tripId, 100);
      expect(places.find((p) => p.id === 'fake-05')).toMatchObject({ custom: true });
      const wide = await bank(auth, tripId, 3000);
      expect(wide.places.filter((p) => p.id === 'fake-05')).toEqual([
        expect.objectContaining({ custom: true }),
      ]);
      const details = await http()
        .get(`/trips/${tripId}/places/fake-05/details`)
        .set('Authorization', auth)
        .expect(200);
      expect(details.body.available).toBe(true);
    });

    it('a custom place that stopped operating is hidden and counted', async () => {
      const { auth, tripId } = await ready();
      await connection
        .collection('trips')
        .updateOne(
          { _id: new Types.ObjectId(tripId) },
          { $set: { customPlaces: [{ placeId: 'fake-closed-2', createdAt: new Date() }] } },
        );
      const other = await ready();
      const before = (await bank(other.auth, other.tripId)).filteredOut;
      const after = await bank(auth, tripId);
      expect(after.places.some((p) => p.id === 'fake-closed-2')).toBe(false);
      expect(after.filteredOut.total).toBe(before.total + 1);
      expect(after.filteredOut.byReason.closedTemporarily).toBe(
        before.byReason.closedTemporarily + 1,
      );
    });

    it('a failed lookup shows a neutral name instead of failing the bank', async () => {
      const { auth, tripId } = await ready();
      await connection
        .collection('trips')
        .updateOne(
          { _id: new Types.ObjectId(tripId) },
          { $set: { customPlaces: [{ placeId: 'fake-08', createdAt: new Date() }] } },
        );
      const spy = jest
        .spyOn(t.app.get(PlaceLookupSource), 'lookup')
        .mockRejectedValueOnce(new Error('cap reached'));
      const { places } = await bank(auth, tripId);
      spy.mockRestore();
      expect(places.find((p) => p.id === 'fake-08')).toMatchObject({
        name: CUSTOM_PLACE_UNAVAILABLE_NAME,
        custom: true,
        nameUnavailable: true,
      });
    });

    it('what a search returned can be added for 10 minutes only', async () => {
      const service = t.app.get(PlaceSearchService);
      const { auth, tripId, id } = await ready();
      await search(auth, tripId, 'coffee').expect(200);
      expect(service.returnedPlace(id, tripId, 'fake-01')).toBeDefined();
      service.now = () => Date.now() + PLACE_SEARCH_TTL_MS + 1;
      try {
        expect((await add(auth, tripId, 'fake-01').expect(400)).body.code).toBe(
          'PLACE_NOT_FROM_SEARCH',
        );
      } finally {
        service.now = () => Date.now();
      }
    });
  });
});
