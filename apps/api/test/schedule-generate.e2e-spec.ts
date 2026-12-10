import { ServiceUnavailableException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { PlaceDetailsService } from '../src/places/place-details.service';
import { PlacesProvider } from '../src/places/places.provider';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** POST /trips/:id/schedule/generate (fake places, fake LLM, no network). */
describe('Schedule builder (e2e)', () => {
  let t: TestApp;
  let userCount = 0;
  const http = () => request(t.app.getHttpServer());

  const newUser = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`g${userCount}@example.com`, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  const newTrip = async (auth: string, extra: Record<string, unknown> = {}) => {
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
        endDate: '2026-12-03',
        purposes: ['culture'],
        interests: [],
        ...extra,
      })
      .expect(201);
    return res.body._id as string;
  };
  const generate = (auth: string, tripId: string, body: object = {}) =>
    http().post(`/trips/${tripId}/schedule/generate`).set('Authorization', auth).send(body);

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  afterEach(() => jest.restoreAllMocks());

  it('counts the placed items whose opening hours are unknown (a number only)', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const placeCount = (body: { items: { kind: string }[] }) =>
      body.items.filter((item) => item.kind === 'place').length;

    // No hours in the server's memory: every placed item is unknown.
    const unknown = await generate(auth, tripId, { seed: 42 }).expect(200);
    expect(placeCount(unknown.body)).toBeGreaterThan(0);
    expect(unknown.body.stats.unknownHours).toBe(placeCount(unknown.body));

    // Fake hours (open around the clock) for every place: nothing unknown.
    jest
      .spyOn(PlaceDetailsService.prototype, 'cachedPeriods')
      .mockReturnValue([{ open: { day: 0, hour: 0, minute: 0 } }]);
    const known = await generate(auth, tripId, { seed: 42 }).expect(200);
    expect(placeCount(known.body)).toBeGreaterThan(0);
    expect(known.body.stats.unknownHours).toBe(0);

    // Nothing about hours is saved on the trip or the schedule.
    const trip = await http().get(`/trips/${tripId}`).set('Authorization', auth).expect(200);
    expect(JSON.stringify(trip.body)).not.toMatch(/unknownHours|periods/);
    const schedule = await http().get(`/trips/${tripId}/schedule`).set('Authorization', auth);
    expect(schedule.body.version).toBe(0);
  });

  it('builds a schedule (not saved) that the real PUT /schedule accepts', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const res = await generate(auth, tripId, { seed: 1234 }).expect(200);

    expect(res.body.seed).toBe(1234);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.stats).toMatchObject({ hoursChecked: false });
    const placeIds = res.body.items
      .filter((item: { kind: string }) => item.kind === 'place')
      .map((item: { placeId: string }) => item.placeId);
    expect(placeIds.length).toBeGreaterThan(0);
    // Card data for exactly the chosen places.
    expect(res.body.places.map((p: { id: string }) => p.id).sort()).toEqual([...placeIds].sort());

    // Nothing saved yet.
    const before = await http().get(`/trips/${tripId}/schedule`).set('Authorization', auth);
    expect(before.body.version).toBe(0);

    const saved = await http()
      .put(`/trips/${tripId}/schedule`)
      .set('Authorization', auth)
      .send({ version: 0, items: res.body.items })
      .expect(200);
    expect(saved.body.version).toBe(1);
    expect(saved.body.items.map((i: { itemId: string }) => i.itemId)).toEqual(
      res.body.items.map((i: { itemId: string }) => i.itemId),
    );
  });

  it('is deterministic for a seed, picks a random seed otherwise, and calls no LLM', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth, { interests: ['museums', 'restaurants'] });
    const llmCalls = t.llm.requests.length;
    const a = await generate(auth, tripId, { seed: 77 }).expect(200);
    const b = await generate(auth, tripId, { seed: 77 }).expect(200);
    expect(b.body.items).toEqual(a.body.items);
    const random = await generate(auth, tripId).expect(200);
    expect(Number.isInteger(random.body.seed)).toBe(true);
    expect(t.llm.requests.length).toBe(llmCalls);
  });

  it('uses the trip arrival and departure times', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth, { arrivalTime: '08:15', departureTime: '22:00' });
    const res = await generate(auth, tripId, { seed: 3 }).expect(200);
    const first = res.body.items.filter((i: { dayIndex: number }) => i.dayIndex === 0);
    expect(first[0]).toMatchObject({ blockType: 'AIRPORT_ARRIVAL', time: '08:15' });
    const last = res.body.items.filter((i: { dayIndex: number }) => i.dayIndex === 2);
    expect(last.at(-1)).toMatchObject({ blockType: 'CUSTOM', title: 'יציאה לשדה', time: '19:00' });
  });

  it("answers 404 for another user's trip", async () => {
    const owner = await newUser();
    const other = await newUser();
    const tripId = await newTrip(owner);
    await generate(other, tripId).expect(404);
    await http().post(`/trips/${tripId}/schedule/generate`).send({}).expect(401);
  });

  it('validates the body strictly', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    for (const body of [
      { seed: -1 },
      { seed: 2 ** 31 },
      { seed: 1.5 },
      { seed: 'abc' },
      { excludePlaceIds: 'fake-01' },
      { excludePlaceIds: ['bad id with spaces'] },
      { excludePlaceIds: ['fake-01', 'fake-01'] },
      { excludePlaceIds: Array.from({ length: 61 }, (_, i) => `fake-${i}`) },
      { other: true },
    ]) {
      await generate(auth, tripId, body).expect(400);
    }
    await generate(auth, tripId, { excludePlaceIds: ['fake-01'] }).expect(200);
    await http()
      .post('/trips/not-an-id/schedule/generate')
      .set('Authorization', auth)
      .send({})
      .expect(400);
  });

  it('answers 422 NOT_ENOUGH_PLACES when the bank has fewer than 3 places', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth, { interests: ['casinos'] });
    const res = await generate(auth, tripId).expect(422);
    expect(res.body.code).toBe('NOT_ENOUGH_PLACES');
  });

  it("passes on Google's daily limit as the usual 503", async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    jest
      .spyOn(t.app.get(PlacesProvider), 'searchNearbyReport')
      .mockRejectedValue(new ServiceUnavailableException('Daily Google request limit reached'));
    const res = await generate(auth, tripId).expect(503);
    expect(res.body.statusCode).toBe(503);
  });

  it('allows 20 builds a minute per user', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    for (let i = 0; i < 20; i += 1) await generate(auth, tripId, { seed: i }).expect(200);
    await generate(auth, tripId).expect(429);
    // Another user is not affected.
    const other = await newUser();
    await generate(other, await newTrip(other)).expect(200);
  });

  it('stores optional HH:mm flight times, rejects bad ones, and clears them with null or ""', async () => {
    const auth = await newUser();
    const trip = (extra: Record<string, unknown>) =>
      http()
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
          interests: [],
          ...extra,
        });
    const created = await trip({ arrivalTime: '09:05', departureTime: '23:59' }).expect(201);
    expect(created.body).toMatchObject({ arrivalTime: '09:05', departureTime: '23:59' });

    const none = await trip({ arrivalTime: null, departureTime: '' }).expect(201);
    expect(none.body.arrivalTime).toBeUndefined();
    expect(none.body.departureTime).toBeUndefined();

    for (const bad of ['24:00', '9:05', '12:60', 'noon', 1200]) {
      await trip({ arrivalTime: bad }).expect(400);
    }

    const id = created.body._id as string;
    const patched = await http()
      .patch(`/trips/${id}`)
      .set('Authorization', auth)
      .send({ arrivalTime: null, departureTime: '' })
      .expect(200);
    expect(patched.body.arrivalTime).toBeUndefined();
    expect(patched.body.departureTime).toBeUndefined();

    const set = await http()
      .patch(`/trips/${id}`)
      .set('Authorization', auth)
      .send({ departureTime: '06:30' })
      .expect(200);
    expect(set.body.departureTime).toBe('06:30');
    await http()
      .patch(`/trips/${id}`)
      .set('Authorization', auth)
      .send({ departureTime: '6:30' })
      .expect(400);
  });
});
