import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** Place details and photos through the API (fake places and details, no network). */
describe('Place details (e2e)', () => {
  let t: TestApp;
  let userCount = 0;
  const http = () => request(t.app.getHttpServer());

  const newUser = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`pd${userCount}@example.com`, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  /** A trip whose places list was just loaded (so the server knows its places). */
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
        interests: ['museums', 'coffee_and_cafes'],
      })
      .expect(201);
    const tripId = res.body._id as string;
    const list = await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    const places = list.body.places as Place[];
    return { tripId, placeId: places[0].id, otherPlaceId: places[1].id };
  };
  const details = (auth: string, tripId: string, placeId: string) =>
    http().get(`/trips/${tripId}/places/${placeId}/details`).set('Authorization', auth);
  const photo = (auth: string, tripId: string, placeId: string, index: string | number) =>
    http().get(`/trips/${tripId}/places/${placeId}/photos/${index}`).set('Authorization', auth);

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  it('returns details for a place of the trip (fake data)', async () => {
    const auth = await newUser();
    const { tripId, placeId } = await tripWithPlaces(auth);
    const res = await details(auth, tripId, placeId).expect(200);
    expect(res.body).toMatchObject({ available: true, rating: 4.6, ratingCount: 1284 });
    expect(res.body.weekdayDescriptions).toHaveLength(7);
    expect(res.body.photos).toHaveLength(3);
    expect(res.body.photos[0].attributions[0].displayName).toBe('Sample Photographer 1');
    expect(JSON.stringify(res.body)).not.toMatch(/\/photos\/sample/);
  });

  it('is NOT_AVAILABLE (no lookup) for a place the server did not send for this trip', async () => {
    const auth = await newUser();
    const { tripId } = await tripWithPlaces(auth);
    const res = await details(auth, tripId, 'ChIJnot-in-this-trip').expect(200);
    expect(res.body).toEqual({
      available: false,
      reason: 'NOT_AVAILABLE',
      message: 'אין פרטים זמינים כרגע',
    });
  });

  it('serves photo addresses only after the details were opened', async () => {
    const auth = await newUser();
    // A place no other test opens (details are cached by place for 10 minutes).
    const { tripId, otherPlaceId: placeId } = await tripWithPlaces(auth);
    await photo(auth, tripId, placeId, 0).expect(404);
    await details(auth, tripId, placeId).expect(200);
    const res = await photo(auth, tripId, placeId, 1).expect(200);
    expect(res.body.url).toMatch(/^data:image\/svg\+xml/);
    await photo(auth, tripId, placeId, 3).expect(404);
  });

  it('answers OFF for a timeline thumbnail while TIMELINE_PLACE_PHOTOS is off', async () => {
    const auth = await newUser();
    const { tripId, placeId } = await tripWithPlaces(auth);
    const res = await http()
      .get(`/trips/${tripId}/places/${placeId}/thumbnail`)
      .set('Authorization', auth)
      .expect(200);
    expect(res.body).toEqual({ available: false, reason: 'OFF' });
  });

  it("is 404 for someone else's trip and 401 without a token", async () => {
    const owner = await newUser();
    const other = await newUser();
    const { tripId, placeId } = await tripWithPlaces(owner);
    await details(other, tripId, placeId).expect(404);
    await photo(other, tripId, placeId, 0).expect(404);
    await http().get(`/trips/${tripId}/places/${placeId}/details`).expect(401);
    await http().get(`/trips/${tripId}/places/${placeId}/photos/0`).expect(401);
  });

  it('rejects a bad trip id, place id or photo index with 400', async () => {
    const auth = await newUser();
    const { tripId, placeId } = await tripWithPlaces(auth);
    await details(auth, 'not-an-id', placeId).expect(400);
    const bad = await details(auth, tripId, encodeURIComponent('bad id!')).expect(400);
    expect(bad.body.message).toBe('placeId is not a valid place id');
    for (const index of ['4', '-1', 'x', '10'])
      await photo(auth, tripId, placeId, index).expect(400);
  });

  it('allows 20 details requests a minute per user (429 after)', async () => {
    const auth = await newUser();
    const { tripId, placeId } = await tripWithPlaces(auth);
    for (let i = 0; i < 20; i += 1) await details(auth, tripId, placeId).expect(200);
    await details(auth, tripId, placeId).expect(429);
  });

  it('the old hours endpoint is gone', async () => {
    const auth = await newUser();
    const { tripId, placeId } = await tripWithPlaces(auth);
    await http()
      .get(`/trips/${tripId}/places/${placeId}/hours`)
      .set('Authorization', auth)
      .expect(404);
  });
});
