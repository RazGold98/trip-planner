import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** Descriptions through the API (fake places, fake LLM, no network). */
describe('Place descriptions (e2e)', () => {
  let t: TestApp;
  let userCount = 0;
  const http = () => request(t.app.getHttpServer());

  const newUser = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`d${userCount}@example.com`, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  const createTrip = async (auth: string) => {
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
        interests: ['museums', 'restaurants', 'coffee_and_cafes'],
      })
      .expect(201);
    return res.body._id as string;
  };
  const describePlaces = (auth: string, tripId: string, placeIds: unknown) =>
    http()
      .post(`/trips/${tripId}/places/descriptions`)
      .set('Authorization', auth)
      .send({ placeIds });

  beforeAll(async () => {
    t = await createTestApp();
  });

  beforeEach(() => t.llm.reset());

  afterAll(async () => {
    await t?.close();
  });

  it('GET /places adds the template description to every place (additive)', async () => {
    const auth = await newUser();
    const tripId = await createTrip(auth);
    const res = await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    const places = res.body.places as Place[];
    expect(places.length).toBeGreaterThan(0);
    for (const p of places) {
      expect(p.descriptionSource).toBe('template');
      expect(p.description).toMatch(/ במרחק .+ מהמלון$/);
    }
    expect(res.body.filteredOut).toBeDefined();
  });

  it('returns AI descriptions for places the trip was just shown, skipping unknown ids', async () => {
    const auth = await newUser();
    const tripId = await createTrip(auth);
    const list = await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    const ids = (list.body.places as Place[]).slice(0, 3).map((p) => p.id);

    const res = await describePlaces(auth, tripId, [...ids, 'ChIJnot-shown']).expect(200);
    expect(Object.keys(res.body.descriptions).sort()).toEqual([...ids].sort());
    for (const id of ids) expect(res.body.descriptions[id].source).toBe('ai');
    const llmCalls = t.llm.requests.filter((r) =>
      r.messages[0].content.includes('place_descriptions'),
    );
    expect(llmCalls).toHaveLength(1);
  });

  it("is 404 for someone else's trip and 401 without a token", async () => {
    const owner = await newUser();
    const other = await newUser();
    const tripId = await createTrip(owner);
    await describePlaces(other, tripId, ['fake-01']).expect(404);
    await http()
      .post(`/trips/${tripId}/places/descriptions`)
      .send({ placeIds: ['fake-01'] })
      .expect(401);
  });

  it.each([
    ['no ids', []],
    ['more than 40 ids', Array.from({ length: 41 }, (_, i) => `fake-${i}`)],
    ['a bad id', ['fake-01', 'bad id!']],
    ['not an array', 'fake-01'],
  ])('rejects %s with 400', async (_label, placeIds) => {
    const auth = await newUser();
    const tripId = await createTrip(auth);
    await describePlaces(auth, tripId, placeIds).expect(400);
  });

  it('allows 10 requests a minute per user (429 after)', async () => {
    const auth = await newUser();
    const tripId = await createTrip(auth);
    for (let i = 0; i < 10; i += 1) await describePlaces(auth, tripId, ['fake-01']).expect(200);
    await describePlaces(auth, tripId, ['fake-01']).expect(429);
    await describePlaces(await newUser(), tripId, ['fake-01']).expect(404);
  });
});
