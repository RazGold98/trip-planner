import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { FakePlaceDetailsSource, PlaceDetailsSource } from '../src/places/place-details.service';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** Timeline thumbnails turned on, with the fake source (no network, never a photo). */
describe('Place thumbnails (e2e, TIMELINE_PLACE_PHOTOS=on)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  const newUser = async (email: string) => {
    const user = await t.app.get(UsersService).create(email, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  const tripWithPlaces = async (auth: string) => {
    const res = await http()
      .post('/trips')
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
        interests: ['museums'],
      })
      .expect(201);
    const tripId = res.body._id as string;
    const list = await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    return { tripId, placeId: (list.body.places as Place[])[0].id };
  };
  const thumbnail = (auth: string, tripId: string, placeId: string) =>
    http().get(`/trips/${tripId}/places/${placeId}/thumbnail`).set('Authorization', auth);

  beforeAll(async () => {
    t = await createTestApp({ TIMELINE_PLACE_PHOTOS: 'on' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('the fake provider has no photo: NONE (the page shows its fallback)', async () => {
    const auth = await newUser('thumb1@example.com');
    const { tripId, placeId } = await tripWithPlaces(auth);
    const res = await thumbnail(auth, tripId, placeId).expect(200);
    expect(res.body).toEqual({ available: false, reason: 'NONE' });
    const source = t.app.get(PlaceDetailsSource) as FakePlaceDetailsSource;
    expect(source.thumbnailCalls).toContain(placeId);
  });

  it('is NOT_AVAILABLE (no lookup) for a place the server did not send for this trip', async () => {
    const auth = await newUser('thumb2@example.com');
    const { tripId } = await tripWithPlaces(auth);
    const source = t.app.get(PlaceDetailsSource) as FakePlaceDetailsSource;
    const before = source.thumbnailCalls.length;
    const res = await thumbnail(auth, tripId, 'ChIJnot-in-this-trip').expect(200);
    expect(res.body).toEqual({ available: false, reason: 'NOT_AVAILABLE' });
    expect(source.thumbnailCalls).toHaveLength(before);
  });

  it("is 404 for someone else's trip and 401 without a token", async () => {
    const owner = await newUser('thumb3@example.com');
    const other = await newUser('thumb4@example.com');
    const { tripId, placeId } = await tripWithPlaces(owner);
    await thumbnail(other, tripId, placeId).expect(404);
    await http().get(`/trips/${tripId}/places/${placeId}/thumbnail`).expect(401);
  });
});
