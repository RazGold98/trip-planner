import { BadGatewayException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { DescriptionService } from '../src/descriptions/description.service';
import { TripPlacesMemory } from '../src/descriptions/trip-places.memory';
import { FakeLlmProvider } from '../src/llm/fake-llm.provider';
import { LLM_QUOTA_REACHED_MESSAGE } from '../src/llm/llm-quota.service';
import { LlmService } from '../src/llm/llm.service';
import type { Place } from '../src/places/place.types';
import { stubConfig } from './utils/google-test-helpers';

const TRIP = '65f000000000000000000001';

const place = (id: string, overrides: Partial<Place> = {}): Place => ({
  id,
  name: `Example ${id}`,
  category: 'coffee_and_cafes',
  lat: 0,
  lng: 0,
  distanceMeters: 362,
  source: 'google',
  verified: true,
  ...overrides,
});

function build() {
  const fake = new FakeLlmProvider();
  const memory = new TripPlacesMemory();
  const service = new DescriptionService(new LlmService(fake, stubConfig()), memory);
  return { fake, memory, service };
}

describe('DescriptionService (unit, fake LLM)', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('describes a batch with ONE LLM call, sending only id, name, type and distance', async () => {
    const { fake, memory, service } = build();
    memory.remember(TRIP, [
      place('a', { address: 'Secret street 1' }),
      place('b', { category: 'restaurants', subcategory: 'pizza', distanceMeters: 1234 }),
    ]);
    const result = await service.describe(TRIP, ['a', 'b']);

    expect(result.descriptions).toEqual({
      a: { text: "בית קפה, 362 מ' מהמלון.", source: 'ai' },
      b: { text: 'מסעדת פיצה, 1.2 ק"מ מהמלון.', source: 'ai' },
    });
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ json: true, temperature: 0.2 });
    const sent = JSON.parse(fake.requests[0].messages[0].content);
    expect(sent.places).toEqual([
      { id: 'p1', name: 'Example a', type: 'בית קפה', distance: "362 מ'" },
      { id: 'p2', name: 'Example b', type: 'מסעדת פיצה', distance: '1.2 ק"מ' },
    ]);
    expect(fake.requests[0].messages[0].content).not.toMatch(/Secret|ChIJ/);
  });

  it('replaces only the invalid answers with the template', async () => {
    const { fake, memory, service } = build();
    memory.remember(TRIP, [place('a'), place('b'), place('c'), place('d'), place('e')]);
    fake.respondWithJson({
      descriptions: [
        { id: 'p1', description: "בית קפה קטן במרחק 362 מ' מהמלון" },
        { id: 'p2', description: 'בית הקפה הכי מפורסם בעיר' },
        { id: 'p3', description: 'בית קפה. עם מאפים.' },
        { id: 'p4', description: 'בית קפה קרוב' },
        { id: 'p4', description: 'בית קפה קרוב מאוד' },
        { id: 'p99', description: 'מקום אחר' },
      ],
    });
    const { descriptions } = await service.describe(TRIP, ['a', 'b', 'c', 'd', 'e']);
    expect(descriptions.a).toEqual({ text: "בית קפה קטן במרחק 362 מ' מהמלון", source: 'ai' });
    for (const id of ['b', 'c', 'd', 'e']) {
      expect(descriptions[id]).toEqual({ text: "בית קפה במרחק 362 מ' מהמלון", source: 'template' });
    }
  });

  it.each([
    ['an LLM failure', (f: FakeLlmProvider) => f.failWith(new BadGatewayException('x'))],
    ['a timeout', (f: FakeLlmProvider) => f.timeOut()],
    [
      'the daily LLM quota',
      (f: FakeLlmProvider) =>
        f.failWith(new ServiceUnavailableException(LLM_QUOTA_REACHED_MESSAGE)),
    ],
    ['invalid JSON', (f: FakeLlmProvider) => f.respondWithText('Sure, here you go')],
    ['broken JSON', (f: FakeLlmProvider) => f.respondWithBrokenJson()],
  ])(
    'uses templates for all places on %s, with a warning without place names',
    async (_l, arrange) => {
      const { fake, memory, service } = build();
      memory.remember(TRIP, [place('a'), place('b')]);
      arrange(fake);
      const { descriptions } = await service.describe(TRIP, ['a', 'b']);
      expect(Object.values(descriptions).every((d) => d.source === 'template')).toBe(true);
      expect(warn).toHaveBeenCalled();
      expect(String(warn.mock.calls[0][0])).not.toMatch(/Example/);
    },
  );

  it('serves accepted descriptions from the 1-hour cache (no second LLM call)', async () => {
    const { fake, memory, service } = build();
    memory.remember(TRIP, [place('a'), place('b')]);
    await service.describe(TRIP, ['a']);
    const again = await service.describe(TRIP, ['a']);
    expect(again.descriptions.a.source).toBe('ai');
    expect(fake.requests).toHaveLength(1);

    // Only the new place goes to the LLM.
    await service.describe(TRIP, ['a', 'b']);
    expect(fake.requests).toHaveLength(2);
    expect(JSON.parse(fake.requests[1].messages[0].content).places).toHaveLength(1);
  });

  it('asks again when the place data (input hash) changes, and does not cache templates', async () => {
    const { fake, memory, service } = build();
    memory.remember(TRIP, [place('a')]);
    fake.respondWithText('not json');
    await service.describe(TRIP, ['a']);
    fake.reset();
    await service.describe(TRIP, ['a']);
    expect(fake.requests).toHaveLength(1);
    memory.remember(TRIP, [place('a', { distanceMeters: 400 })]);
    await service.describe(TRIP, ['a']);
    expect(fake.requests).toHaveLength(2);
  });

  it('skips places that are not in the trip memory (and asks nothing when none are)', async () => {
    const { fake, memory, service } = build();
    memory.remember(TRIP, [place('a')]);
    const { descriptions } = await service.describe(TRIP, ['a', 'unknown']);
    expect(Object.keys(descriptions)).toEqual(['a']);
    const other = await service.describe('65f000000000000000000099', ['a']);
    expect(other.descriptions).toEqual({});
    expect(fake.requests).toHaveLength(1);
  });
});
