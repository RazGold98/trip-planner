import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { autosave, initialAutosave } from '../src/utils/autosave.ts';
import {
  BLOCK_TYPES,
  blockIcon,
  blockLabel,
  blockTitle,
  cleanBlockTitle,
} from '../src/utils/blocks.ts';
import {
  addItem,
  adoptItemIds,
  dayCounts,
  dayItems,
  dedupe,
  fromServer,
  MAX_ITEMS_PER_DAY,
  MAX_SCHEDULE_ITEMS,
  moveItem,
  normalize,
  removeItem,
  reorderDay,
  placeKey,
  type ScheduleEntry,
  setTitle,
  addBlock,
  entryKey,
  addError,
  setNote,
  setTime,
  sortDayByTime,
  toPayload,
  missingOutcome,
  MISSING_PLACE_TEXTS,
} from '../src/utils/schedule.ts';
import { tripDays } from '../src/utils/trip-days.ts';

/** A place shows as its id; a block as its type (and custom title). */
const label = (i: ScheduleEntry) =>
  i.kind === 'place' ? i.placeId : `${i.blockType}${i.title ? `:${i.title}` : ''}`;
const ids = (items: ScheduleEntry[], day: number) => dayItems(items, day).map(label);
const build = (spec: Record<number, string[]>): ScheduleEntry[] =>
  Object.entries(spec).flatMap(([day, places]) =>
    places.map((placeId, order) => ({
      kind: 'place' as const,
      placeId,
      dayIndex: Number(day),
      order,
    })),
  );
const k = placeKey;

describe('tripDays', () => {
  it('lists every day inclusive with Hebrew labels', () => {
    const days = tripDays('2026-12-10T00:00:00.000Z', '2026-12-12T00:00:00.000Z');
    assert.deepEqual(
      days.map((d) => [d.index, d.iso, d.label]),
      [
        [0, '2026-12-10', 'יום ה׳ 10.12'],
        [1, '2026-12-11', 'יום ו׳ 11.12'],
        [2, '2026-12-12', 'יום ש׳ 12.12'],
      ],
    );
  });

  it('handles a same-day trip and month/year boundaries', () => {
    assert.equal(tripDays('2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z').length, 1);
    assert.deepEqual(
      tripDays('2026-12-30T00:00:00Z', '2027-01-02T00:00:00Z').map((d) => d.label),
      ['יום ד׳ 30.12', 'יום ה׳ 31.12', 'יום ו׳ 1.1', 'יום ש׳ 2.1'],
    );
    assert.equal(tripDays('2028-02-28T00:00:00Z', '2028-03-01T00:00:00Z').length, 3);
  });

  it('does not drift with the time of day, and is empty for a reversed range', () => {
    assert.equal(tripDays('2026-12-10T23:30:00Z', '2026-12-11T00:10:00Z').length, 2);
    assert.deepEqual(tripDays('2026-12-11', '2026-12-10'), []);
    assert.deepEqual(tripDays('nope', '2026-12-10'), []);
  });
});

describe('schedule operations', () => {
  it('adds at the end or at an index, and rejects duplicates and bad days', () => {
    let { items } = addItem([], 'a', 0, 3);
    ({ items } = addItem(items, 'b', 0, 3));
    ({ items } = addItem(items, 'c', 0, 3, 1));
    assert.deepEqual(ids(items, 0), ['a', 'c', 'b']);
    assert.equal(addItem(items, 'a', 1, 3).error, 'DUPLICATE');
    assert.equal(addItem(items, 'z', 3, 3).error, 'BAD_DAY');
  });

  it('enforces the per-day and total limits', () => {
    const fullDay = build({ 0: Array.from({ length: MAX_ITEMS_PER_DAY }, (_, i) => `d${i}`) });
    assert.equal(addItem(fullDay, 'x', 0, 5).error, 'DAY_FULL');
    assert.equal(addItem(fullDay, 'x', 1, 5).error, undefined);
    const full: ScheduleEntry[] = Array.from({ length: MAX_SCHEDULE_ITEMS }, (_, i) => ({
      kind: 'place' as const,
      placeId: `p${i}`,
      dayIndex: i % 5,
      order: Math.floor(i / 5),
    }));
    assert.equal(addItem(full, 'x', 0, 5).error, 'TRIP_FULL');
  });

  it('removes and renumbers', () => {
    const items = removeItem(build({ 0: ['a', 'b', 'c'] }), k('b'));
    assert.deepEqual(
      items.map((i) => [label(i), i.order]),
      [
        ['a', 0],
        ['c', 1],
      ],
    );
  });

  it('reorders within a day', () => {
    const items = reorderDay(build({ 0: ['a', 'b', 'c'], 1: ['x'] }), 0, 0, 2);
    assert.deepEqual(ids(items, 0), ['b', 'c', 'a']);
    assert.deepEqual(ids(items, 1), ['x']);
    assert.deepEqual(ids(reorderDay(items, 0, 0, 9), 0), ['b', 'c', 'a']);
  });

  it('moves between days (to the end or an index), with the day limit', () => {
    const items = build({ 0: ['a', 'b'], 1: ['x', 'y'] });
    const moved = moveItem(items, k('a'), 1, 2, 1).items;
    assert.deepEqual(ids(moved, 0), ['b']);
    assert.deepEqual(ids(moved, 1), ['x', 'a', 'y']);
    assert.deepEqual(ids(moveItem(items, k('b'), 1, 2).items, 1), ['x', 'y', 'b']);
    assert.deepEqual(ids(moveItem(items, k('a'), 0, 2, 1).items, 0), ['b', 'a']);
    const full = build({
      0: ['a'],
      1: Array.from({ length: MAX_ITEMS_PER_DAY }, (_, i) => `d${i}`),
    });
    assert.equal(moveItem(full, k('a'), 1, 2).error, 'DAY_FULL');
    assert.equal(moveItem(items, k('nope'), 1, 2).error, 'NOT_FOUND');
  });

  it('sorts a day by time: timed first by time, the others keep their order after them', () => {
    let items = build({ 0: ['a', 'b', 'c', 'd'] });
    items = setTime(items, k('c'), '09:00');
    items = setTime(items, k('a'), '14:30');
    items = setTime(items, k('b'), 'bad');
    assert.deepEqual(ids(sortDayByTime(items, 0), 0), ['c', 'a', 'b', 'd']);
  });

  it('cleans notes and drops empty ones', () => {
    let items = setNote(build({ 0: ['a'] }), k('a'), 'לקנות\u0000 כרטיסים');
    assert.equal(items[0].note, 'לקנות  כרטיסים');
    items = setNote(items, k('a'), '   ');
    assert.equal('note' in items[0], false);
    assert.equal(setNote(build({ 0: ['a'] }), k('a'), 'x'.repeat(300))[0].note?.length, 200);
  });

  it('normalizes, dedupes, counts per day, and maps the server answer', () => {
    assert.deepEqual(
      normalize([
        { kind: 'place', placeId: 'b', dayIndex: 1, order: 9 },
        { kind: 'place', placeId: 'a', dayIndex: 0, order: 5 },
      ]).map((i) => [label(i), i.order]),
      [
        ['a', 0],
        ['b', 0],
      ],
    );
    assert.equal(dedupe(build({ 0: ['a'], 1: ['a', 'b'] })).length, 2);
    assert.deepEqual(dayCounts(build({ 0: ['a', 'b'], 2: ['c'] }), 3), [2, 0, 1]);
    const server = fromServer([
      {
        itemId: 'u1',
        placeId: 'a',
        dayIndex: 0,
        order: 0,
        time: '10:00',
        place: { x: 1 },
      } as never,
    ]);
    assert.deepEqual(server, [
      { kind: 'place', itemId: 'u1', placeId: 'a', dayIndex: 0, order: 0, time: '10:00' },
    ]);
  });

  it('adopts server item ids without changing the local order, and builds the payload', () => {
    const local = build({ 0: ['a', 'b'] });
    const adopted = adoptItemIds(local, [{ itemId: 'u2', placeId: 'b', dayIndex: 0, order: 0 }]);
    assert.deepEqual(
      adopted.map((i) => [label(i), i.itemId]),
      [
        ['a', undefined],
        ['b', 'u2'],
      ],
    );
    assert.deepEqual(
      toPayload([{ kind: 'place', placeId: 'a', dayIndex: 0, order: 3, note: '  hi ' }]),
      [{ kind: 'place', placeId: 'a', dayIndex: 0, order: 0, note: 'hi' }],
    );
  });
});

describe('schedule blocks', () => {
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const add = (
    items: ScheduleEntry[],
    blockType: (typeof BLOCK_TYPES)[number],
    day = 0,
    title?: string,
  ) => addBlock(items, { itemId: id(), blockType, title }, day, 3);

  it('adds each type at the end of the day, and the same type more than once', () => {
    let items = build({ 0: ['a'] });
    for (const type of ['AIRPORT_ARRIVAL', 'REST', 'NAP', 'REST'] as const) {
      const result = add(items, type);
      assert.equal(result.error, undefined);
      items = result.items;
    }
    ({ items } = add(items, 'CUSTOM', 0, '  ארוחה\u0000 משפחתית  '));
    ({ items } = add(items, 'NAP', 1));
    assert.deepEqual(ids(items, 0), [
      'a',
      'AIRPORT_ARRIVAL',
      'REST',
      'NAP',
      'REST',
      'CUSTOM:ארוחה משפחתית',
    ]);
    assert.deepEqual(ids(items, 1), ['NAP']);
    assert.deepEqual(dayCounts(items, 3), [6, 1, 0]);
  });

  it('needs a title only for CUSTOM, and never keeps one on the fixed types', () => {
    assert.equal(add([], 'CUSTOM').error, 'BAD_TITLE');
    assert.equal(add([], 'CUSTOM', 0, ' \u0001 ').error, 'BAD_TITLE');
    const [rest] = add([], 'REST', 0, 'ignored').items;
    assert.equal('title' in rest, false);
    const [custom] = add([], 'CUSTOM', 0, 'x'.repeat(60)).items;
    assert.equal(custom.kind === 'block' && custom.title?.length, 40);
    assert.equal(add([], 'REST', 3).error, 'BAD_DAY');
  });

  it('moves blocks between days, reorders them with places, and removes them', () => {
    let { items } = add(build({ 0: ['a', 'b'], 1: ['x'] }), 'NAP');
    const nap = dayItems(items, 0)[2];
    items = moveItem(items, entryKey(nap), 1, 3, 0).items;
    assert.deepEqual(ids(items, 0), ['a', 'b']);
    assert.deepEqual(ids(items, 1), ['NAP', 'x']);
    items = reorderDay(items, 1, 0, 1);
    assert.deepEqual(ids(items, 1), ['x', 'NAP']);
    items = removeItem(items, entryKey(nap));
    assert.deepEqual(ids(items, 1), ['x']);
  });

  it('counts blocks toward the day and trip limits', () => {
    let items: ScheduleEntry[] = [];
    for (let i = 0; i < MAX_ITEMS_PER_DAY; i++) items = add(items, 'REST').items;
    assert.equal(add(items, 'NAP').error, 'DAY_FULL');
    assert.equal(addItem(items, 'p', 0, 3).error, 'DAY_FULL');
    assert.equal(addError(items, 0, 3), 'DAY_FULL');
    assert.equal(addError(items, 1, 3), undefined);
    const many: ScheduleEntry[] = Array.from({ length: MAX_SCHEDULE_ITEMS }, (_, i) => ({
      kind: 'block' as const,
      itemId: `b${i}`,
      blockType: 'NAP' as const,
      dayIndex: i % 5,
      order: Math.floor(i / 5),
    }));
    assert.equal(addBlock(many, { itemId: id(), blockType: 'REST' }, 0, 5).error, 'TRIP_FULL');
  });

  it('sorts by time with blocks and places mixed', () => {
    let { items } = add(build({ 0: ['a', 'b'] }), 'AIRPORT_ARRIVAL');
    ({ items } = add(items, 'NAP'));
    const [, , arrival, nap] = dayItems(items, 0);
    items = setTime(items, entryKey(nap), '15:00');
    items = setTime(items, k('b'), '11:00');
    items = setTime(items, entryKey(arrival), '08:30');
    assert.deepEqual(ids(sortDayByTime(items, 0), 0), ['AIRPORT_ARRIVAL', 'b', 'NAP', 'a']);
  });

  it('sets notes and renames custom blocks (empty names refused)', () => {
    let { items } = add([], 'CUSTOM', 0, 'ישן');
    const key = entryKey(items[0]);
    items = setNote(items, key, 'להביא מתנה');
    assert.equal(items[0].note, 'להביא מתנה');
    const renamed = setTitle(items, key, '  חדש ');
    assert.equal(renamed.error, undefined);
    assert.deepEqual(ids(renamed.items, 0), ['CUSTOM:חדש']);
    assert.equal(setTitle(items, key, '   ').error, 'BAD_TITLE');
  });

  it('maps server blocks (and old items without a kind) and builds the payload', () => {
    const local = fromServer([
      { itemId: 'p1', placeId: 'a', dayIndex: 0, order: 0 },
      { itemId: 'b1', kind: 'block', blockType: 'REST', title: 'x', dayIndex: 0, order: 1 },
      {
        itemId: 'b2',
        kind: 'block',
        blockType: 'CUSTOM',
        title: 'יום הולדת',
        dayIndex: 0,
        order: 2,
      },
      { itemId: 'b3', kind: 'block', blockType: 'LUNCH', dayIndex: 0, order: 3 },
    ]);
    assert.deepEqual(ids(local, 0), ['a', 'REST', 'CUSTOM:יום הולדת']);
    assert.equal(local[0].kind, 'place');
    assert.deepEqual(toPayload(local), [
      { kind: 'place', itemId: 'p1', placeId: 'a', dayIndex: 0, order: 0 },
      { kind: 'block', itemId: 'b1', blockType: 'REST', dayIndex: 0, order: 1 },
      {
        kind: 'block',
        itemId: 'b2',
        blockType: 'CUSTOM',
        title: 'יום הולדת',
        dayIndex: 0,
        order: 2,
      },
    ]);
    // Server ids are adopted for places only; blocks already have theirs.
    assert.deepEqual(adoptItemIds(local, []), local);
  });

  it('labels and icons for every block type', () => {
    assert.deepEqual(
      BLOCK_TYPES.map((type) => [blockLabel(type), blockIcon(type)]),
      [
        ['הגעה מהשדה', 'plane-landing'],
        ['מנוחה', 'sofa'],
        ['שנ״צ', 'zzz'],
        ['בלוק חופשי', 'pencil'],
      ],
    );
    assert.equal(blockTitle({ blockType: 'CUSTOM', title: 'מוזיאון' }), 'מוזיאון');
    assert.equal(blockTitle({ blockType: 'CUSTOM' }), 'בלוק חופשי');
    assert.equal(blockTitle({ blockType: 'NAP', title: 'x' }), 'שנ״צ');
    assert.equal(cleanBlockTitle(' a b  c '), 'a b c');
  });
});

describe('autosave state machine', () => {
  const run = (events: Parameters<typeof autosave>[1][]) => {
    let state = initialAutosave;
    const effects: string[] = [];
    for (const event of events) {
      const next = autosave(state, event);
      state = next.state;
      effects.push(...next.effects);
    }
    return { state, effects };
  };

  it('debounces a change, then saves once', () => {
    const { state, effects } = run([{ type: 'CHANGE' }, { type: 'CHANGE' }, { type: 'FLUSH' }]);
    assert.deepEqual(effects, ['START_DEBOUNCE', 'START_DEBOUNCE', 'SAVE']);
    assert.deepEqual(state, { dirty: false, inFlight: true, failed: false });
  });

  it('never overlaps saves: changes during a save go out right after it', () => {
    const { state, effects } = run([
      { type: 'CHANGE' },
      { type: 'FLUSH' },
      { type: 'CHANGE' },
      { type: 'FLUSH' },
      { type: 'SAVE_OK' },
      { type: 'SAVE_OK' },
    ]);
    assert.deepEqual(effects, ['START_DEBOUNCE', 'SAVE', 'SAVE']);
    assert.deepEqual(state, { dirty: false, inFlight: false, failed: false });
  });

  it('does nothing on a flush without changes', () => {
    assert.deepEqual(run([{ type: 'FLUSH' }]).effects, []);
  });

  it('keeps changes after a failed save, and a retry sends them', () => {
    const failed = run([{ type: 'CHANGE' }, { type: 'FLUSH' }, { type: 'SAVE_ERROR' }]);
    assert.deepEqual(failed.state, { dirty: true, inFlight: false, failed: true });
    const retried = autosave(failed.state, { type: 'FLUSH' });
    assert.deepEqual(retried.effects, ['SAVE']);
  });

  it('reloads on a conflict', () => {
    const { state, effects } = run([
      { type: 'CHANGE' },
      { type: 'FLUSH' },
      { type: 'SAVE_CONFLICT' },
    ]);
    assert.deepEqual(effects.at(-1), 'RELOAD');
    assert.deepEqual(state, initialAutosave);
  });
});

describe('missingOutcome (a scheduled place without data)', () => {
  it('a place that is gone is remembered and says so', () => {
    assert.deepEqual(missingOutcome({ unavailable: true }), {
      reason: 'unavailable',
      remember: true,
    });
    assert.equal(MISSING_PLACE_TEXTS.unavailable, 'המקום כבר לא זמין');
  });

  it('a failed lookup (cap, Google down) is not remembered and asks to try later', () => {
    assert.deepEqual(missingOutcome({ lookupFailed: true }), { reason: 'failed', remember: false });
    assert.equal(MISSING_PLACE_TEXTS.failed, 'לא הצלחנו לטעון את המקום כרגע, נסו שוב מאוחר יותר');
  });
});
