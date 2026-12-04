import { BadGatewayException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER, FAKE_HIDDEN_SEEDS } from '../src/places/fake-places.provider';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** Hidden places and opening hours through the API (fake places, fake LLM, no network). */
describe('Verification layers (e2e)', () => {
  let t: TestApp;
  let authA: string;
  const http = () => request(t.app.getHttpServer());
  const HIDDEN_IDS = FAKE_HIDDEN_SEEDS.map((seed) => seed.id);
  const ALL_REASONS = {
    total: 4,
    byReason: { closedPermanently: 1, closedTemporarily: 1, unknown: 1, missingData: 1 },
  };

  const userAuth = async (email: string) => {
    const user = await t.app.get(UsersService).create(email, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  const createTrip = async (auth: string, interests: string[]) => {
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
        interests,
      })
      .expect(201);
    return res.body._id as string;
  };

  beforeAll(async () => {
    t = await createTestApp();
    authA = await userAuth('a@example.com');
  });

  beforeEach(() => {
    t.llm.reset();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await t?.close();
  });

  describe('GET /trips/:id/places', () => {
    const interests = ['museums', 'coffee_and_cafes', 'bars_and_cocktails', 'restaurants'];

    it('hides closed, unknown-status and incomplete places from Nearby and Text Search, and counts them', async () => {
      const tripId = await createTrip(authA, interests);
      const res = await http()
        .get(`/trips/${tripId}/places`)
        .set('Authorization', authA)
        .expect(200);
      const places = res.body.places as Place[];

      expect(places.length).toBeGreaterThan(0);
      expect(places.some((p) => HIDDEN_IDS.includes(p.id))).toBe(false);
      expect(places.some((p) => p.personalized)).toBe(true);
      // Each hidden place counts once, even when both searches found it.
      expect(res.body.filteredOut).toEqual(ALL_REASONS);
      // Numbers only: no names or other Google content in the summary.
      expect(JSON.stringify(res.body.filteredOut)).not.toMatch(/Fake|closed-|nameless/);
    });

    it('chip counts (categories of the returned places) include verified places only', async () => {
      const tripId = await createTrip(authA, interests);
      const res = await http()
        .get(`/trips/${tripId}/places`)
        .set('Authorization', authA)
        .expect(200);
      const museums = (res.body.places as Place[]).filter((p) => p.category === 'museums');
      expect(museums.map((p) => p.name)).not.toContain('Fake Closed Museum');
      expect(museums.length).toBe(1);
    });

    it('keeps filtering on the fallback path (search plan failed)', async () => {
      t.llm.failWith(new BadGatewayException('LLM provider request failed'));
      const tripId = await createTrip(authA, interests);
      const res = await http()
        .get(`/trips/${tripId}/places`)
        .set('Authorization', authA)
        .expect(200);
      expect((res.body.places as Place[]).some((p) => 'personalized' in p)).toBe(false);
      expect((res.body.places as Place[]).some((p) => HIDDEN_IDS.includes(p.id))).toBe(false);
      expect(res.body.filteredOut).toEqual(ALL_REASONS);
    });

    it('reports zero hidden places when none fit the radius', async () => {
      const tripId = await createTrip(authA, ['nature']);
      const res = await http()
        .get(`/trips/${tripId}/places`)
        .set('Authorization', authA)
        .expect(200);
      expect(res.body.filteredOut.total).toBe(0);
    });
  });
});
