import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { SWIPE_MIN_DISTANCE, swipeDayStep } from '../src/utils/day-swipe.ts';

describe('day swipe (RTL)', () => {
  it('a swipe toward the left is the next day, toward the right the day before', () => {
    assert.equal(swipeDayStep(-80, 5), 1);
    assert.equal(swipeDayStep(80, -5), -1);
  });

  it('acts only past the threshold', () => {
    assert.equal(swipeDayStep(-(SWIPE_MIN_DISTANCE - 1), 0), 0);
    assert.equal(swipeDayStep(SWIPE_MIN_DISTANCE, 0), -1);
    assert.equal(swipeDayStep(0, 0), 0);
  });

  it('a mostly vertical move is a scroll, never a swipe', () => {
    assert.equal(swipeDayStep(-90, 80), 0);
    assert.equal(swipeDayStep(90, -200), 0);
    assert.equal(swipeDayStep(-150, 90), 1);
  });
});
