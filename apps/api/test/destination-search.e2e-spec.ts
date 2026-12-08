import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import {
  DestinationSearchSource,
  FakeDestinationSearchSource,
} from '../src/places/destination-search.source';
import { DestinationSearchService } from '../src/places/destination-search.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * The trip form's destination search (fake source, never Google) and the canonical
 * destination stored on trips.
 *
 *  - GET /places/destinations/autocomplete?input=&sessionToken= -> [{ placeId, mainText, secondaryText }]
 *  - GET /places/destinations/:placeId?sessionToken=            -> canonical names and coordinates
 */
describe('Destination search (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let fake: FakeDestinationSearchSource;
  let auth: string;
  let userCount = 0;
  const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';
  const http = () => request(t.app.getHttpServer());
  const search = (query: Record<string, string>, authHeader = auth) =>
    http().get('/places/destinations/autocomplete').query(query).set('Authorization', authHeader);
  const resolve = (placeId: string, query: Record<string, string> = { sessionToken: SESSION }) =>
    http().get(`/places/destinations/${placeId}`).query(query).set('Authorization', auth);

  const newUserAuth = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`d${userCount}@example.com`, 'not-a-hash');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    return `Bearer ${token}`;
  };

  const RIO_CANONICAL = {
    destinationPlaceId: 'fake_city_rio',
    destinationCityHe: "ריו דה ז'נרו",
    destinationCityEn: 'Rio de Janeiro',
    destinationCountryHe: 'ברזיל',
    destinationCountryEn: 'Brazil',
    destinationCountryCode: 'BR',
    destinationLat: -22.9068,
    destinationLng: -43.1729,
  };
  const trip = (overrides: Record<string, unknown> = {}) => ({
    destinationCity: 'ריו דה זנרו',
    destinationCountry: 'ברזיל',
    hotelName: 'Hotel',
    lat: -22.97,
    lng: -43.18,
    startDate: '2026-12-01',
    endDate: '2026-12-05',
    purposes: ['food'],
    interests: ['museums'],
    ...overrides,
  });

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
    fake = t.app.get(DestinationSearchSource) as FakeDestinationSearchSource;
  });

  beforeEach(async () => {
    fake.autocompleteCalls.length = 0;
    fake.detailsCalls.length = 0;
    auth = await newUserAuth();
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('autocomplete', () => {
    it('needs a token (401)', async () => {
      await http()
        .get('/places/destinations/autocomplete')
        .query({ input: 'רומא', sessionToken: SESSION })
        .expect(401);
      expect(fake.autocompleteCalls).toHaveLength(0);
    });

    it.each([
      ['no input', { sessionToken: SESSION }],
      ['a 1-character input', { input: 'ר', sessionToken: SESSION }],
      ['an input over 80 characters', { input: 'א'.repeat(81), sessionToken: SESSION }],
      ['a control character', { input: 'רו\u0007מא', sessionToken: SESSION }],
      ['no session token', { input: 'רומא' }],
      ['a session token that is not a UUID', { input: 'רומא', sessionToken: 'abc' }],
      ['an unknown parameter', { input: 'רומא', sessionToken: SESSION, lang: 'en' }],
    ])('rejects %s with 400', async (_label, query) => {
      await search(query).expect(400);
      expect(fake.autocompleteCalls).toHaveLength(0);
    });

    it('finds Rio for the typo "ריו דה זנרו" (main and secondary text)', async () => {
      const res = await search({ input: ' ריו  דה זנרו ', sessionToken: SESSION }).expect(200);
      expect(res.body).toEqual([
        {
          placeId: 'fake_city_rio',
          mainText: "ריו דה ז'נרו",
          secondaryText: "מדינת ריו דה ז'נרו, ברזיל",
        },
      ]);
      // Spaces collapsed before the source sees the text.
      expect(fake.autocompleteCalls[0]).toEqual({ input: 'ריו דה זנרו', sessionToken: SESSION });
    });

    it('answers an identical search from memory', async () => {
      t.app.get(DestinationSearchService).now = () => Date.now() + 365 * 24 * 3600 * 1000;
      await search({ input: 'בודפשט', sessionToken: SESSION }).expect(200);
      await search({ input: 'בודפשט', sessionToken: SESSION }).expect(200);
      expect(fake.autocompleteCalls).toHaveLength(1);
      t.app.get(DestinationSearchService).now = () => Date.now();
    });

    it('limits each user to 40 searches a minute (429)', async () => {
      for (let i = 0; i < 40; i += 1) {
        await search({ input: 'רומא', sessionToken: SESSION }).expect(200);
      }
      await search({ input: 'רומא', sessionToken: SESSION }).expect(429);
      await search({ input: 'רומא', sessionToken: SESSION }, await newUserAuth()).expect(200);
    });
  });

  describe('resolve', () => {
    it('returns the canonical names and coordinates, ending the session with its token', async () => {
      const res = await resolve('fake_city_rio').expect(200);
      expect(res.body).toEqual({
        placeId: 'fake_city_rio',
        cityHe: "ריו דה ז'נרו",
        cityEn: 'Rio de Janeiro',
        countryHe: 'ברזיל',
        countryEn: 'Brazil',
        countryCode: 'BR',
        lat: -22.9068,
        lng: -43.1729,
      });
      expect(fake.detailsCalls[0]).toEqual({
        placeId: 'fake_city_rio',
        language: 'he',
        sessionToken: SESSION,
      });
    });

    it('answers 404 for an unknown place and 400 for bad input', async () => {
      await resolve('fake_city_nowhere').expect(404);
      await resolve('bad id!').expect(400);
      await resolve('fake_city_rio', {}).expect(400);
      await resolve('fake_city_rio', { sessionToken: 'nope' }).expect(400);
    });
  });

  describe('canonical destination on trips', () => {
    it('stores the canonical fields and fills city/country from the Hebrew names', async () => {
      const res = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send(trip(RIO_CANONICAL))
        .expect(201);
      expect(res.body).toMatchObject({
        ...RIO_CANONICAL,
        destinationCity: "ריו דה ז'נרו",
        destinationCountry: 'ברזיל',
      });
      const stored = await connection
        .collection('trips')
        .findOne({ _id: new Types.ObjectId(res.body._id as string) });
      expect(stored?.destinationLocationExpiresAt.getTime()).toBeGreaterThan(
        Date.now() + 24 * 24 * 3600 * 1000,
      );
    });

    it.each([
      ['a placeId without the Hebrew city', { ...RIO_CANONICAL, destinationCityHe: undefined }],
      ['a placeId without coordinates', { ...RIO_CANONICAL, destinationLat: undefined }],
      ['a bad placeId', { ...RIO_CANONICAL, destinationPlaceId: 'bad id!' }],
      ['a latitude out of range', { ...RIO_CANONICAL, destinationLat: 95 }],
      ['a longitude that is not a number', { ...RIO_CANONICAL, destinationLng: 'west' }],
      ['a lower-case country code', { ...RIO_CANONICAL, destinationCountryCode: 'br' }],
      ['a city over 100 characters', { ...RIO_CANONICAL, destinationCityEn: 'x'.repeat(101) }],
      ['a control character', { ...RIO_CANONICAL, destinationCityHe: 'ריו\u0000' }],
    ])('rejects %s with 400', async (_label, overrides) => {
      await http().post('/trips').set('Authorization', auth).send(trip(overrides)).expect(400);
    });

    it('still saves a free-text trip (no canonical fields)', async () => {
      const res = await http().post('/trips').set('Authorization', auth).send(trip()).expect(201);
      expect(res.body.destinationCity).toBe('ריו דה זנרו');
      expect(res.body.destinationPlaceId).toBeUndefined();
    });

    it('loads an old trip saved before the canonical fields', async () => {
      const userId = (await t.app.get(JwtService).decode(auth.slice(7))).sub as string;
      const { insertedId } = await connection.collection('trips').insertOne({
        userId: new Types.ObjectId(userId),
        destinationCity: 'רומא',
        destinationCountry: 'איטליה',
        hotelName: 'Old hotel',
        startDate: new Date('2025-05-01'),
        endDate: new Date('2025-05-04'),
        purposes: ['food'],
        interests: ['museums'],
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const res = await http()
        .get(`/trips/${insertedId.toHexString()}`)
        .set('Authorization', auth)
        .expect(200);
      expect(res.body.destinationCity).toBe('רומא');
      expect(res.body.destinationPlaceId).toBeUndefined();
    });

    it('PATCH: picking a city sets the fields; typing a city without picking clears them', async () => {
      const created = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send(trip())
        .expect(201);
      const id = created.body._id as string;

      const picked = await http()
        .patch(`/trips/${id}`)
        .set('Authorization', auth)
        .send(RIO_CANONICAL)
        .expect(200);
      expect(picked.body).toMatchObject({ ...RIO_CANONICAL, destinationCity: "ריו דה ז'נרו" });

      // Other edits leave the canonical destination alone.
      const notes = await http()
        .patch(`/trips/${id}`)
        .set('Authorization', auth)
        .send({ notes: 'hi' })
        .expect(200);
      expect(notes.body.destinationPlaceId).toBe('fake_city_rio');

      const typed = await http()
        .patch(`/trips/${id}`)
        .set('Authorization', auth)
        .send({ destinationCity: 'ריו', destinationCountry: 'ברזיל' })
        .expect(200);
      expect(typed.body.destinationCity).toBe('ריו');
      for (const key of Object.keys(RIO_CANONICAL)) expect(typed.body[key]).toBeUndefined();
    });

    it('hides the coordinates once their 25 days have passed', async () => {
      const res = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send(trip(RIO_CANONICAL))
        .expect(201);
      await connection
        .collection('trips')
        .updateOne(
          { _id: new Types.ObjectId(res.body._id as string) },
          { $set: { destinationLocationExpiresAt: new Date(Date.now() - 1000) } },
        );
      const later = await http()
        .get(`/trips/${res.body._id}`)
        .set('Authorization', auth)
        .expect(200);
      expect(later.body.destinationLat).toBeUndefined();
      expect(later.body.destinationCityEn).toBe('Rio de Janeiro');
    });
  });
});
