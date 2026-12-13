import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseTripView, tripViewSearch } from '../src/utils/trip-tabs.ts';

describe('parseTripView', () => {
  it('reads the tab and the 1-based day', () => {
    assert.deepEqual(parseTripView('?tab=map&day=3', 5), { tab: 'map', day: 2 });
    assert.deepEqual(parseTripView('?tab=discover', 5), { tab: 'discover' });
  });

  it('falls back to the schedule tab', () => {
    assert.deepEqual(parseTripView('', 5), { tab: 'schedule' });
    assert.deepEqual(parseTripView('?tab=settings', 5), { tab: 'schedule' });
  });

  it('ignores a day outside the trip or not a whole number', () => {
    assert.deepEqual(parseTripView('?day=0', 5), { tab: 'schedule' });
    assert.deepEqual(parseTripView('?day=6', 5), { tab: 'schedule' });
    assert.deepEqual(parseTripView('?day=2.5', 5), { tab: 'schedule' });
    assert.deepEqual(parseTripView('?day=abc', 5), { tab: 'schedule' });
    assert.deepEqual(parseTripView('?day=5', 5), { tab: 'schedule', day: 4 });
  });
});

describe('tripViewSearch', () => {
  it('writes the tab and the day, keeping other parameters', () => {
    assert.equal(tripViewSearch('?x=1', { tab: 'map', day: 2 }), '?x=1&tab=map&day=3');
  });

  it('leaves out the default tab', () => {
    assert.equal(tripViewSearch('?tab=map&day=1', { tab: 'schedule' }), '?day=1');
    assert.equal(tripViewSearch('?tab=map', { tab: 'schedule' }), '');
  });

  it('changes only what is given', () => {
    assert.equal(tripViewSearch('?tab=yoni&day=2', { day: 0 }), '?tab=yoni&day=1');
  });

  it('round-trips', () => {
    const search = tripViewSearch('', { tab: 'discover', day: 4 });
    assert.deepEqual(parseTripView(search, 7), { tab: 'discover', day: 4 });
  });
});
