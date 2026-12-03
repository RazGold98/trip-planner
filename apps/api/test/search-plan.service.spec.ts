import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import { LLM_QUOTA_REACHED_MESSAGE } from '../src/llm/llm-quota.service';
import {
  REGENERATION_COOLDOWN_MS,
  type SearchPlanTrip,
  SearchPlanService,
} from '../src/search-plan/search-plan.service';
import { createTestApp, TestApp } from './utils/test-app';

/** SearchPlanService with the fake LLM and an in-memory MongoDB (never a real LLM). */
describe('SearchPlanService', () => {
  let t: TestApp;
  let connection: Connection;
  let service: SearchPlanService;

  const trip = (overrides: Partial<SearchPlanTrip> = {}): SearchPlanTrip => ({
    _id: new Types.ObjectId(),
    destinationCity: 'Rome',
    destinationCountry: 'Italy',
    hotelName: 'Test Hotel',
    interests: ['museums', 'nightlife'],
    purposes: ['culture'],
    ...overrides,
  });
  const plans = () => connection.collection('search_plans');
  const expireCooldown = (tripId: SearchPlanTrip['_id']) =>
    plans().updateOne(
      { tripId: new Types.ObjectId(String(tripId)) },
      { $set: { lastAttemptAt: new Date(Date.now() - REGENERATION_COOLDOWN_MS - 1000) } },
    );

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
    service = t.app.get(SearchPlanService);
  });

  beforeEach(async () => {
    t.llm.reset();
    await plans().deleteMany({});
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await t?.close();
  });

  it('generates a plan with the fake LLM (JSON mode, low temperature) and stores it', async () => {
    const rome = trip();
    const plan = await service.getPlan(rome);
    expect(plan).toEqual([
      { interest: 'museums', query: 'museums near Test Hotel, Rome' },
      { interest: 'nightlife', query: 'nightlife near Test Hotel, Rome' },
    ]);
    expect(t.llm.requests).toHaveLength(1);
    expect(t.llm.requests[0]).toMatchObject({ json: true, temperature: 0.2 });
    expect(t.llm.requests[0].system).toMatch(/search queries only/i);
    expect(t.llm.requests[0].system).toMatch(/never name or invent specific places/i);

    const stored = await plans().findOne({ tripId: rome._id });
    expect(stored?.queries).toHaveLength(2);
    expect(stored?.inputHash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored?.createdAt).toBeInstanceOf(Date);
  });

  it('reuses the stored plan while the inputs are unchanged (no LLM call)', async () => {
    const rome = trip();
    await service.getPlan(rome);
    // Order of interests/purposes and spacing/case of the destination do not matter.
    const again = await service.getPlan({
      ...rome,
      destinationCity: '  rome ',
      interests: ['nightlife', 'museums'],
    });
    expect(again).toHaveLength(2);
    expect(t.llm.requests).toHaveLength(1);
  });

  it('regenerates when the inputs change (after the one-minute limit)', async () => {
    const rome = trip();
    await service.getPlan(rome);
    await expireCooldown(rome._id);
    const changed = await service.getPlan({ ...rome, interests: ['museums', 'nature'] });
    expect(changed?.map((q) => q.interest)).toEqual(['museums', 'nature']);
    expect(t.llm.requests).toHaveLength(2);
  });

  it('regenerates at most once a minute per trip (falls back meanwhile)', async () => {
    const rome = trip();
    await service.getPlan(rome);
    // Inputs change twice within the minute: no new LLM call, standard search instead.
    await expect(service.getPlan({ ...rome, interests: ['nature'] })).resolves.toBeNull();
    await expect(service.getPlan({ ...rome, interests: ['beaches'] })).resolves.toBeNull();
    expect(t.llm.requests).toHaveLength(1);

    // Another trip is not affected.
    await expect(service.getPlan(trip())).resolves.not.toBeNull();
    expect(t.llm.requests).toHaveLength(2);
  });

  it('shares one LLM call between concurrent requests for the same trip', async () => {
    const rome = trip();
    const results = await Promise.all([
      service.getPlan(rome),
      service.getPlan(rome),
      service.getPlan(rome),
    ]);
    expect(results.every((r) => r?.length === 2)).toBe(true);
    expect(t.llm.requests).toHaveLength(1);
  });

  it.each([
    [
      'an LLM failure',
      () => t.llm.failWith(new BadGatewayException('LLM provider request failed')),
    ],
    ['a timeout', () => t.llm.timeOut()],
    [
      'the daily LLM quota',
      () => t.llm.failWith(new ServiceUnavailableException(LLM_QUOTA_REACHED_MESSAGE)),
    ],
    ['invalid JSON', () => t.llm.respondWithText('Sure! Try visiting museums.')],
    ['broken JSON', () => t.llm.respondWithBrokenJson()],
    [
      'JSON with no valid queries',
      () => t.llm.respondWithJson({ queries: [{ interest: 'hiking', query: '' }] }),
    ],
  ])(
    'falls back (null) on %s, logs a warning, and does not retry within the minute',
    async (_label, arrange) => {
      arrange();
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const rome = trip();
      await expect(service.getPlan(rome)).resolves.toBeNull();
      expect(warn).toHaveBeenCalled();
      expect(String(warn.mock.calls[0][0])).not.toMatch(/sk-|Bearer/);

      t.llm.reset();
      await expect(service.getPlan(rome)).resolves.toBeNull();
      expect(t.llm.requests).toHaveLength(0);

      // After the minute, a working LLM produces the plan.
      await expireCooldown(rome._id);
      await expect(service.getPlan(rome)).resolves.toHaveLength(2);
    },
  );

  it('accepts a plan wrapped in a ```json fence', async () => {
    t.llm.respondWithFencedJson({
      queries: [{ interest: 'museums', query: 'Vatican area museums' }],
    });
    await expect(service.getPlan(trip())).resolves.toEqual([
      { interest: 'museums', query: 'Vatican area museums' },
    ]);
  });

  it('makes no plan (and no LLM call) for a trip without interests', async () => {
    await expect(service.getPlan(trip({ interests: [] }))).resolves.toBeNull();
    expect(t.llm.requests).toHaveLength(0);
  });

  it('remove() deletes the trip plan', async () => {
    const rome = trip();
    await service.getPlan(rome);
    await service.remove(rome._id);
    expect(await plans().countDocuments({ tripId: rome._id })).toBe(0);
  });
});
