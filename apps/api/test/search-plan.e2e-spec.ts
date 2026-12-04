import { BadGatewayException, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection } from 'mongoose';
import request from 'supertest';
import { templateDescription } from '../src/descriptions/template-description';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import type { FilteredPlace } from '../src/places/place-verification';
import type { Place, PlaceSearchResult, SearchTextParams } from '../src/places/place.types';
import { PlacesProvider } from '../src/places/places.provider';
import { PersonalizedPlacesService } from '../src/search-plan/personalized-places.service';
import type { SearchPlanService } from '../src/search-plan/search-plan.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * GET /trips/:id/places with the search plan: fake LLM + fake places provider
 * (never real Google or OpenRouter).
 */
describe('Personalized places (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let auth: string;
  const http = () => request(t.app.getHttpServer());

  const createTrip = async (interests: string[]) => {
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
  const getPlaces = (tripId: string, query: Record<string, string | number> = {}) =>
    http().get(`/trips/${tripId}/places`).query(query).set('Authorization', auth);

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
    const user = await t.app.get(UsersService).create('plan@example.com', 'not-a-hash');
    auth = `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  });

  beforeEach(async () => {
    t.llm.reset();
    await connection.collection('search_plans').deleteMany({});
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await t?.close();
  });

  it('marks places found by the plan as personalized, the others not', async () => {
    const tripId = await createTrip(['restaurants', 'museums']);
    const res = await getPlaces(tripId).expect(200);
    const places = res.body.places as Place[];

    expect(places.length).toBeGreaterThan(0);
    expect(places.every((p) => typeof p.personalized === 'boolean')).toBe(true);
    const personalized = places.filter((p) => p.personalized);
    // Fake text search: the 3 nearest restaurants and the 2 nearest museums, minus the
    // hidden ones (a nameless restaurant, a permanently closed museum).
    expect(personalized.map((p) => p.category).sort()).toEqual([
      'museums',
      'restaurants',
      'restaurants',
    ]);
    expect(places.some((p) => p.category === 'restaurants' && !p.personalized)).toBe(true);
    // Still sorted by distance, no duplicate ids.
    const distances = places.map((p) => p.distanceMeters);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(new Set(places.map((p) => p.id)).size).toBe(places.length);
  });

  it('asks the LLM once per trip and reuses the stored plan on later page loads', async () => {
    const tripId = await createTrip(['museums']);
    await getPlaces(tripId).expect(200);
    await getPlaces(tripId, { radiusMeters: 5000 }).expect(200);
    await getPlaces(tripId).expect(200);
    expect(t.llm.requests).toHaveLength(1);
    expect(await connection.collection('search_plans').countDocuments()).toBe(1);
  });

  it('returns exactly the old result when the plan fails', async () => {
    const tripId = await createTrip(['restaurants', 'museums']);
    t.llm.failWith(new BadGatewayException('LLM provider request failed'));
    const res = await getPlaces(tripId).expect(200);

    const standard = await t.app.get(PlacesProvider).searchNearby({
      lat: FAKE_CENTER.lat,
      lng: FAKE_CENTER.lng,
      radiusMeters: 3000,
      interests: ['restaurants', 'museums'],
      limit: 200,
    });
    // The same places, plus the template description the endpoint adds (stage 3.4).
    expect(res.body.places).toEqual(
      standard.map((place) => ({
        ...place,
        description: templateDescription(place),
        descriptionSource: 'template',
      })),
    );
    expect((res.body.places as Place[]).some((p) => 'personalized' in p)).toBe(false);
  });

  it('returns the old result when the model answer is invalid', async () => {
    const tripId = await createTrip(['museums']);
    t.llm.respondWithText('I recommend the Colosseum.');
    const res = await getPlaces(tripId).expect(200);
    expect((res.body.places as Place[]).some((p) => 'personalized' in p)).toBe(false);
  });

  it('leaves the cuisine searches (restaurants chip) unchanged and asks no LLM', async () => {
    const tripId = await createTrip(['restaurants']);
    const res = await getPlaces(tripId, { cuisines: 'true' }).expect(200);
    expect((res.body.places as Place[]).some((p) => 'personalized' in p)).toBe(false);
    expect(t.llm.requests).toHaveLength(0);
  });

  it('deleting the trip deletes its plan', async () => {
    const tripId = await createTrip(['museums']);
    await getPlaces(tripId).expect(200);
    await http().delete(`/trips/${tripId}`).set('Authorization', auth).expect(204);
    expect(await connection.collection('search_plans').countDocuments()).toBe(0);
  });
});

describe('PersonalizedPlacesService merge (unit, stubs)', () => {
  const place = (id: string, distanceMeters: number): Place => ({
    id,
    name: id,
    category: 'museums',
    lat: 0,
    lng: 0,
    distanceMeters,
    source: 'google',
    verified: true,
  });
  const trip = {
    _id: '65f000000000000000000001',
    destinationCity: 'Rome',
    destinationCountry: 'Italy',
    hotelName: 'H',
    interests: ['museums' as const],
    purposes: [],
  };

  const filteredItem = (id: string | undefined, reason: FilteredPlace['reason']): FilteredPlace =>
    id ? { id, reason } : { reason };

  function build(
    nearby: PlaceSearchResult,
    planned: PlaceSearchResult | Error,
    plan: unknown = [{ interest: 'museums', query: 'q' }],
  ) {
    const textCalls: SearchTextParams[] = [];
    const places = {
      searchNearbyReport: async () => nearby,
      searchTextReport: async (p: SearchTextParams) => {
        textCalls.push(p);
        if (planned instanceof Error) throw planned;
        return planned;
      },
    } as unknown as PlacesProvider;
    const plans = { getPlan: async () => plan } as unknown as SearchPlanService;
    return { service: new PersonalizedPlacesService(places, plans), textCalls };
  }

  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('adds plan-only places, marks shared ones personalized, dedupes by id, sorts and keeps the limit', async () => {
    const { service } = build(
      { places: [place('a', 100), place('b', 300)], filtered: [] },
      { places: [place('b', 300), place('c', 200)], filtered: [] },
    );
    const result = await service.findPlaces(trip, { lat: 0, lng: 0, radiusMeters: 3000, limit: 2 });
    expect(result.places.map((p) => [p.id, p.personalized])).toEqual([
      ['a', false],
      ['c', true],
    ]);
  });

  it('counts hidden places from both searches once each, by reason', async () => {
    const { service } = build(
      {
        places: [place('a', 100)],
        filtered: [
          filteredItem('closed', 'CLOSED_PERMANENTLY'),
          filteredItem('reno', 'CLOSED_TEMPORARILY'),
          filteredItem(undefined, 'MISSING_DATA'),
        ],
      },
      {
        places: [],
        filtered: [
          filteredItem('closed', 'CLOSED_PERMANENTLY'),
          filteredItem('new', 'STATUS_UNKNOWN'),
        ],
      },
    );
    const result = await service.findPlaces(trip, {
      lat: 0,
      lng: 0,
      radiusMeters: 3000,
      limit: 200,
    });
    expect(result.filteredOut).toEqual({
      total: 4,
      byReason: { closedPermanently: 1, closedTemporarily: 1, unknown: 1, missingData: 1 },
    });
  });

  it('returns the Nearby Search result (still filtered) when Text Search fails or there is no plan', async () => {
    const nearby: PlaceSearchResult = {
      places: [place('a', 100)],
      filtered: [filteredItem('closed', 'CLOSED_PERMANENTLY')],
    };
    const expected = {
      places: nearby.places,
      filteredOut: {
        total: 1,
        byReason: { closedPermanently: 1, closedTemporarily: 0, unknown: 0, missingData: 0 },
      },
    };
    const failing = build(nearby, new Error('boom'));
    await expect(
      failing.service.findPlaces(trip, { lat: 0, lng: 0, radiusMeters: 3000, limit: 200 }),
    ).resolves.toEqual(expected);
    const noPlan = build(nearby, { places: [], filtered: [] }, null);
    await expect(
      noPlan.service.findPlaces(trip, { lat: 0, lng: 0, radiusMeters: 3000, limit: 200 }),
    ).resolves.toEqual(expected);
    expect(noPlan.textCalls).toHaveLength(0);
  });
});
