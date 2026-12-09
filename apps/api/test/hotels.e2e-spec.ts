import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import { UsersService } from '../src/users/users.service';
import {
  createTestApp,
  FAKE_HOTEL_LOCATION,
  FAKE_HOTEL_SUGGESTIONS,
  TestApp,
} from './utils/test-app';

/**
 * Requirements for the hotel search used by the trip form (fake HotelAutocompleteService).
 *
 * Contract:
 *  - GET /places/hotels/autocomplete?input=&sessionToken=&lang=[&lat=&lng=]
 *                                                              -> 200 [{ placeId, name, address }]
 *  - GET /places/hotels/:placeId?sessionToken=&lang=           -> 200 { placeId, address, lat, lng } | 404
 *  - Both need "Authorization: Bearer <token>" (401 otherwise).
 *  - input: 3-100 characters after trim; sessionToken: a UUID; placeId: letters, digits, _ and -.
 */
describe('Hotels (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let auth: string;

  const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';
  const http = () => request(t.app.getHttpServer());

  const autocomplete = (query: Record<string, string>) =>
    http().get('/places/hotels/autocomplete').query(query).set('Authorization', auth);
  const details = (placeId: string, query: Record<string, string>) =>
    http().get(`/places/hotels/${placeId}`).query(query).set('Authorization', auth);

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
  });

  beforeEach(async () => {
    t.hotels.reset();
    const user = await t.app.get(UsersService).create('a@example.com', 'not-a-real-hash');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    auth = `Bearer ${token}`;
  });

  afterEach(async () => {
    await connection.collection('users').deleteMany({});
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('GET /places/hotels/autocomplete', () => {
    it('returns 401 without a token', async () => {
      await http()
        .get('/places/hotels/autocomplete')
        .query({ input: 'Hotel', sessionToken: SESSION })
        .expect(401);
      expect(t.hotels.autocompleteCalls).toHaveLength(0);
    });

    it('returns 200 with the mapped suggestions and passes the trimmed input', async () => {
      const res = await autocomplete({
        input: '  Hotel Art ',
        sessionToken: SESSION,
        lang: 'he',
      }).expect(200);

      expect(res.body).toEqual(FAKE_HOTEL_SUGGESTIONS);
      expect(t.hotels.autocompleteCalls).toEqual([
        { input: 'Hotel Art', sessionToken: SESSION, languageCode: 'he' },
      ]);
    });

    it('passes the destination center as numbers when lat and lng are given', async () => {
      await autocomplete({
        input: 'Hotel',
        sessionToken: SESSION,
        lat: '52.3676',
        lng: '4.9041',
      }).expect(200);
      expect(t.hotels.autocompleteCalls).toEqual([
        {
          input: 'Hotel',
          sessionToken: SESSION,
          languageCode: undefined,
          near: { lat: 52.3676, lng: 4.9041 },
        },
      ]);
    });

    it('passes no destination when lat and lng are missing', async () => {
      await autocomplete({ input: 'Hotel', sessionToken: SESSION }).expect(200);
      expect(t.hotels.autocompleteCalls[0]).not.toHaveProperty('near');
    });

    it.each([
      ['lat without lng', { input: 'Hotel', sessionToken: SESSION, lat: '52.3' }],
      ['lng without lat', { input: 'Hotel', sessionToken: SESSION, lng: '4.9' }],
      ['a lat out of range', { input: 'Hotel', sessionToken: SESSION, lat: '91', lng: '4.9' }],
      ['a lng out of range', { input: 'Hotel', sessionToken: SESSION, lat: '52', lng: '181' }],
      ['a lat that is not a number', { input: 'Hotel', sessionToken: SESSION, lat: 'x', lng: '4' }],
    ])('returns 400 for %s', async (_label, query) => {
      await autocomplete(query as Record<string, string>).expect(400);
      expect(t.hotels.autocompleteCalls).toHaveLength(0);
    });

    it.each([
      ['input shorter than 3 characters', { input: 'ab', sessionToken: SESSION }],
      ['input of only spaces around 2 characters', { input: '  ab  ', sessionToken: SESSION }],
      ['input longer than 100 characters', { input: 'x'.repeat(101), sessionToken: SESSION }],
      ['a missing input', { sessionToken: SESSION }],
      ['a sessionToken that is not a UUID', { input: 'Hotel', sessionToken: 'not-a-uuid' }],
      ['a missing sessionToken', { input: 'Hotel' }],
      ['an invalid lang', { input: 'Hotel', sessionToken: SESSION, lang: 'english!' }],
    ])('returns 400 for %s', async (_label, query) => {
      await autocomplete(query as Record<string, string>).expect(400);
      expect(t.hotels.autocompleteCalls).toHaveLength(0);
    });
  });

  describe('GET /places/hotels/:placeId', () => {
    it('returns 401 without a token', async () => {
      await http().get('/places/hotels/ChIJabc').query({ sessionToken: SESSION }).expect(401);
    });

    it('returns 200 with { placeId, address, lat, lng }', async () => {
      const res = await details('ChIJ_abc-123', { sessionToken: SESSION }).expect(200);

      expect(res.body).toEqual({
        placeId: 'ChIJ_abc-123',
        address: 'Fake Address, Rome, Italy',
        ...FAKE_HOTEL_LOCATION,
      });
      expect(t.hotels.detailsCalls).toEqual([
        { placeId: 'ChIJ_abc-123', sessionToken: SESSION, languageCode: undefined },
      ]);
    });

    it('returns 404 when the place has no location', async () => {
      t.hotels.returnNull();
      await details('ChIJabc', { sessionToken: SESSION }).expect(404);
    });

    it('returns 400 for a bad sessionToken', async () => {
      await details('ChIJabc', { sessionToken: '123' }).expect(400);
      expect(t.hotels.detailsCalls).toHaveLength(0);
    });

    it.each([
      ['a dot', 'ChIJ.abc'],
      ['an encoded slash', 'ChIJ%2Fabc'],
      ['a space', 'ChIJ%20abc'],
    ])('returns 400 for a placeId with %s', async (_label, placeId) => {
      await details(placeId, { sessionToken: SESSION }).expect(400);
      expect(t.hotels.detailsCalls).toHaveLength(0);
    });
  });
});
