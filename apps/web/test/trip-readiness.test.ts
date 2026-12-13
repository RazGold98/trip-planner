import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { emptyDaysText, tripReadiness } from '../src/utils/telegram.ts';

const place = (dayIndex: number) => ({ kind: 'place' as const, dayIndex });
const block = (dayIndex: number) => ({ kind: 'block' as const, dayIndex });

describe('trip readiness for "שלח ליוני"', () => {
  it('counts days with entries, places as stops, and the empty days', () => {
    const items = [place(0), place(0), block(1), place(3), block(9)];
    assert.deepEqual(tripReadiness(items, 5), {
      daysWithStops: 3,
      stops: 3,
      emptyDays: [2, 4],
    });
  });

  it('an empty schedule: every day is empty', () => {
    assert.deepEqual(tripReadiness([], 3), { daysWithStops: 0, stops: 0, emptyDays: [0, 1, 2] });
  });

  it('the warning text', () => {
    assert.equal(emptyDaysText([]), undefined);
    assert.equal(emptyDaysText([5]), 'יום 6 ריק');
    assert.equal(emptyDaysText([1, 5]), 'ימים 2, 6 ריקים');
    assert.equal(emptyDaysText([0, 1, 2, 3]), '4 ימים ריקים');
  });
});
