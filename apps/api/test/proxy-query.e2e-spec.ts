import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { UsersService } from '../src/users/users.service';
import { createTestApp, FAKE_HOTEL_SUGGESTIONS, TestApp } from './utils/test-app';

/**
 * A proxy rewrite (Vercel /api/:path*) can add `path=<the path>` to the query string.
 * Every route with a query DTO must ignore that one key, and still reject other
 * unknown query parameters with 400.
 */
describe('Stray "path" query parameter from a proxy (e2e)', () => {
  let t: TestApp;
  let auth: string;
  let tripId: string;
  const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
    const user = await t.app.get(UsersService).create('proxy@example.com', 'not-a-real-hash');
    const token = await t.app
      .get(JwtService)
      .signAsync({ sub: user.id as string, email: user.email });
    auth = `Bearer ${token}`;

    const trip = await http()
      .post('/trips?path=trips')
      .set('Authorization', auth)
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
      })
      .expect(201);
    tripId = trip.body._id as string;
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('GET /places/hotels/autocomplete', () => {
    it('works with ?input=x&path=y', async () => {
      const res = await http()
        .get(
          `/places/hotels/autocomplete?input=Hotel&sessionToken=${SESSION}&lang=he&path=places%2Fhotels%2Fautocomplete`,
        )
        .set('Authorization', auth)
        .expect(200);
      expect(res.body).toEqual(FAKE_HOTEL_SUGGESTIONS);
      expect(t.hotels.autocompleteCalls.at(-1)).toMatchObject({ input: 'Hotel' });
    });

    it('still rejects any other unknown query parameter with 400', async () => {
      const res = await http()
        .get(`/places/hotels/autocomplete?input=Hotel&sessionToken=${SESSION}&debug=1`)
        .set('Authorization', auth)
        .expect(400);
      expect(res.body.message).toEqual(['property debug should not exist']);
    });

    it('still rejects an unknown parameter that only looks like path', async () => {
      await http()
        .get(`/places/hotels/autocomplete?input=Hotel&sessionToken=${SESSION}&paths=x`)
        .set('Authorization', auth)
        .expect(400);
    });
  });

  describe('GET /places/hotels/:placeId', () => {
    it('works with a stray path parameter', async () => {
      await http()
        .get(`/places/hotels/fake-hotel-1?sessionToken=${SESSION}&path=places%2Fhotels%2Fx`)
        .set('Authorization', auth)
        .expect((res) => expect([200, 404]).toContain(res.status));
    });

    it('still rejects another unknown parameter', async () => {
      await http()
        .get(`/places/hotels/fake-hotel-1?sessionToken=${SESSION}&extra=1`)
        .set('Authorization', auth)
        .expect(400);
    });
  });

  describe('GET /trips/:id/places', () => {
    it('works with radiusMeters, limit and a stray path parameter', async () => {
      const res = await http()
        .get(`/trips/${tripId}/places?radiusMeters=2000&limit=5&path=trips%2F${tripId}%2Fplaces`)
        .set('Authorization', auth)
        .expect(200);
      expect(Array.isArray(res.body.places)).toBe(true);
      expect(res.body.places.length).toBeLessThanOrEqual(5);
    });

    it('still rejects another unknown parameter', async () => {
      await http()
        .get(`/trips/${tripId}/places?radiusMeters=2000&sort=name`)
        .set('Authorization', auth)
        .expect(400);
    });
  });

  it('leaves routes without a query DTO working (GET /trips, GET /me)', async () => {
    await http().get('/trips?path=trips').set('Authorization', auth).expect(200);
    await http().get('/me?path=me').set('Authorization', auth).expect(200);
  });
});
