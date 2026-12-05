import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { autosave, initialAutosave } from '../src/utils/autosave.ts';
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
  type ScheduleEntry,
  setNote,
  setTime,
  sortDayByTime,
  toPayload,
} from '../src/utils/schedule.ts';
import { tripDays } from '../src/utils/trip-days.ts';

const ids = (items: ScheduleEntry[], day: number) => dayItems(items, day).map((i) => i.placeId);
const build = (spec: Record<number, string[]>) =>
  Object.entries(spec).flatMap(([day, places]) =>
    places.map((placeId, order) => ({ placeId, dayIndex: Number(day), order })),
  );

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
    const full = Array.from({ length: MAX_SCHEDULE_ITEMS }, (_, i) => ({
      placeId: `p${i}`,
      dayIndex: i % 5,
      order: Math.floor(i / 5),
    }));
    assert.equal(addItem(full, 'x', 0, 5).error, 'TRIP_FULL');
  });

  it('removes and renumbers', () => {
    const items = removeItem(build({ 0: ['a', 'b', 'c'] }), 'b');
    assert.deepEqual(
      items.map((i) => [i.placeId, i.order]),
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
    const moved = moveItem(items, 'a', 1, 2, 1).items;
    assert.deepEqual(ids(moved, 0), ['b']);
    assert.deepEqual(ids(moved, 1), ['x', 'a', 'y']);
    assert.deepEqual(ids(moveItem(items, 'b', 1, 2).items, 1), ['x', 'y', 'b']);
    assert.deepEqual(ids(moveItem(items, 'a', 0, 2, 1).items, 0), ['b', 'a']);
    const full = build({
      0: ['a'],
      1: Array.from({ length: MAX_ITEMS_PER_DAY }, (_, i) => `d${i}`),
    });
    assert.equal(moveItem(full, 'a', 1, 2).error, 'DAY_FULL');
    assert.equal(moveItem(items, 'nope', 1, 2).error, 'NOT_FOUND');
  });

  it('sorts a day by time: timed first by time, the others keep their order after them', () => {
    let items = build({ 0: ['a', 'b', 'c', 'd'] });
    items = setTime(items, 'c', '09:00');
    items = setTime(items, 'a', '14:30');
    items = setTime(items, 'b', 'bad');
    assert.deepEqual(ids(sortDayByTime(items, 0), 0), ['c', 'a', 'b', 'd']);
  });

  it('cleans notes and drops empty ones', () => {
    let items = setNote(build({ 0: ['a'] }), 'a', 'לקנות\u0000 כרטיסים');
    assert.equal(items[0].note, 'לקנות  כרטיסים');
    items = setNote(items, 'a', '   ');
    assert.equal('note' in items[0], false);
    assert.equal(setNote(build({ 0: ['a'] }), 'a', 'x'.repeat(300))[0].note?.length, 200);
  });

  it('normalizes, dedupes, counts per day, and maps the server answer', () => {
    assert.deepEqual(
      normalize([
        { placeId: 'b', dayIndex: 1, order: 9 },
        { placeId: 'a', dayIndex: 0, order: 5 },
      ]).map((i) => [i.placeId, i.order]),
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
      { itemId: 'u1', placeId: 'a', dayIndex: 0, order: 0, time: '10:00' },
    ]);
  });

  it('adopts server item ids without changing the local order, and builds the payload', () => {
    const local = build({ 0: ['a', 'b'] });
    const adopted = adoptItemIds(local, [{ itemId: 'u2', placeId: 'b', dayIndex: 0, order: 0 }]);
    assert.deepEqual(
      adopted.map((i) => [i.placeId, i.itemId]),
      [
        ['a', undefined],
        ['b', 'u2'],
      ],
    );
    assert.deepEqual(toPayload([{ placeId: 'a', dayIndex: 0, order: 3, note: '  hi ' }]), [
      { placeId: 'a', dayIndex: 0, order: 0, note: 'hi' },
    ]);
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
