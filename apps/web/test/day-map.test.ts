import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createMapsLoader,
  mapsScriptUrl,
  type MapsApi,
} from '../src/components/daymap/google-maps.ts';
import {
  boundsOf,
  dayMarkers,
  dayNumbers,
  isDayMapShown,
  isSinglePoint,
  markerCardTarget,
  scheduledOf,
} from '../src/utils/day-map.ts';
import type { ScheduleEntry } from '../src/utils/schedule.ts';

const place = (placeId: string, dayIndex: number, order: number, time?: string): ScheduleEntry => ({
  kind: 'place',
  placeId,
  dayIndex,
  order,
  time,
});

const block = (itemId: string, dayIndex: number, order: number): ScheduleEntry => ({
  kind: 'block',
  itemId,
  blockType: 'REST',
  dayIndex,
  order,
});

const places = new Map([
  ['a', { name: 'Museum', lat: 41.9, lng: 12.49 }],
  ['b', { name: 'Park', lat: 41.91, lng: 12.5 }],
  ['c', { name: 'Cafe', lat: 41.88, lng: 12.47 }],
  ['bad', { name: 'Broken', lat: Number.NaN, lng: 12.5 }],
]);

describe('day map markers', () => {
  it("numbers the day's located places 1..n in the schedule order", () => {
    const items = [place('c', 0, 2, '15:00'), place('a', 0, 0, '09:00'), place('b', 0, 1, '12:00')];
    const markers = dayMarkers(items, 0, places);
    assert.deepEqual(
      markers.map((m) => [m.number, m.placeId, m.key, m.name]),
      [
        [1, 'a', 'place:a', 'Museum'],
        [2, 'b', 'place:b', 'Park'],
        [3, 'c', 'place:c', 'Cafe'],
      ],
    );
    assert.deepEqual({ lat: markers[0].lat, lng: markers[0].lng }, { lat: 41.9, lng: 12.49 });
  });

  it('skips blocks, places without data or position, and other days (no number taken)', () => {
    const items = [
      block('arrival', 0, 0),
      place('a', 0, 1),
      place('unknown', 0, 2),
      block('rest', 0, 3),
      place('bad', 0, 4),
      place('c', 0, 5),
      place('b', 1, 0),
    ];
    const markers = dayMarkers(items, 0, places);
    assert.deepEqual(
      markers.map((m) => [m.number, m.placeId]),
      [
        [1, 'a'],
        [2, 'c'],
      ],
    );
  });

  it('is empty for a day with no located places', () => {
    assert.deepEqual(dayMarkers([block('nap', 0, 0)], 0, places), []);
    assert.deepEqual(dayMarkers([], 3, places), []);
  });
});

describe('shared stop numbers (timeline and map)', () => {
  it('gives each located place the same number as its map pin, keyed by entry', () => {
    const items = [
      block('arrival', 0, 0),
      place('b', 0, 2, '12:00'),
      place('a', 0, 1, '09:00'),
      place('unknown', 0, 3),
      place('c', 0, 4),
      place('a2', 1, 0),
    ];
    const numbers = dayNumbers(items, 0, places);
    assert.deepEqual(
      [...numbers],
      [
        ['place:a', 1],
        ['place:b', 2],
        ['place:c', 3],
      ],
    );
    for (const marker of dayMarkers(items, 0, places)) {
      assert.equal(numbers.get(marker.key), marker.number);
    }
  });

  it('blocks and places without a position have no number', () => {
    const numbers = dayNumbers([block('rest', 0, 0), place('bad', 0, 1)], 0, places);
    assert.equal(numbers.get('block:rest'), undefined);
    assert.equal(numbers.get('place:bad'), undefined);
    assert.equal(numbers.size, 0);
  });
});

describe('day map bounds', () => {
  it('covers the hotel and every place', () => {
    const bounds = boundsOf([
      { lat: 41.9, lng: 12.49 },
      { lat: 41.88, lng: 12.52 },
      { lat: 41.95, lng: 12.47 },
    ]);
    assert.deepEqual(bounds, { south: 41.88, west: 12.47, north: 41.95, east: 12.52 });
    assert.equal(isSinglePoint(bounds!), false);
  });

  it('skips missing or invalid points; null when nothing is left', () => {
    assert.deepEqual(boundsOf([null, { lat: 10, lng: 20 }, { lat: 200, lng: 0 }, undefined]), {
      south: 10,
      west: 20,
      north: 10,
      east: 20,
    });
    assert.equal(boundsOf([]), null);
    assert.equal(boundsOf([null, { lat: Number.NaN, lng: 1 }]), null);
  });

  it('a single point (hotel only) is centered, not fitted', () => {
    assert.equal(isSinglePoint(boundsOf([{ lat: 1, lng: 2 }])!), true);
  });
});

describe('day map card', () => {
  it('is hidden without a browser key', () => {
    assert.equal(isDayMapShown({ apiKey: undefined, status: 'idle', hasPoints: true }), false);
    assert.equal(isDayMapShown({ apiKey: '  ', status: 'idle', hasPoints: true }), false);
  });

  it('is hidden when the script failed, or when there is nothing to show', () => {
    assert.equal(isDayMapShown({ apiKey: 'k', status: 'failed', hasPoints: true }), false);
    assert.equal(isDayMapShown({ apiKey: 'k', status: 'ready', hasPoints: false }), false);
  });

  it('is shown with a key while loading and when ready', () => {
    for (const status of ['idle', 'loading', 'ready'] as const) {
      assert.equal(isDayMapShown({ apiKey: 'k', status, hasPoints: true }), true);
    }
  });
});

describe('maps script loader (mocked, no network)', () => {
  const fakeApi = {} as MapsApi;

  it('loads the script once per page, shared by every caller', async () => {
    const urls: string[] = [];
    const load = createMapsLoader((url) => {
      urls.push(url);
      return Promise.resolve(fakeApi);
    });
    const [first, second] = await Promise.all([load('browser-key'), load('browser-key')]);
    assert.equal(first, fakeApi);
    assert.equal(second, fakeApi);
    await load('browser-key');
    assert.equal(urls.length, 1);
    assert.equal(urls[0], mapsScriptUrl('browser-key'));
  });

  it('never injects the script without a key', async () => {
    let calls = 0;
    const load = createMapsLoader(() => {
      calls += 1;
      return Promise.resolve(fakeApi);
    });
    await assert.rejects(load(undefined), /NO_MAPS_KEY/);
    await assert.rejects(load(' '), /NO_MAPS_KEY/);
    assert.equal(calls, 0);
  });

  it('a failed load stays failed (no retry until the page reloads)', async () => {
    let calls = 0;
    const load = createMapsLoader(() => {
      calls += 1;
      return Promise.reject(new Error('MAPS_SCRIPT'));
    });
    await assert.rejects(load('k'), /MAPS_SCRIPT/);
    await assert.rejects(load('k'), /MAPS_SCRIPT/);
    assert.equal(calls, 1);
  });

  it('asks for the async loader with a callback, the key in the query', () => {
    const url = new URL(mapsScriptUrl('a b&c'));
    assert.equal(url.origin + url.pathname, 'https://maps.googleapis.com/maps/api/js');
    assert.equal(url.searchParams.get('key'), 'a b&c');
    assert.equal(url.searchParams.get('loading'), 'async');
    assert.equal(url.searchParams.get('callback'), '__tripDayMapReady');
  });
});

describe('day map: a click on a pin', () => {
  const days = [{ iso: '2026-12-06' }, { iso: '2026-12-07' }];
  const items = [place('a', 0, 0, '09:00'), place('b', 1, 0), block('r', 1, 1)];

  it("a scheduled place's pin opens its card with the item's day and time", () => {
    const [marker] = dayMarkers(items, 0, places);
    assert.deepEqual(markerCardTarget(marker.key, items, days, places), {
      place: places.get('a'),
      scheduled: { isoDate: '2026-12-06', time: '09:00' },
    });
    // An item without a time: the day only (the hours line then says nothing).
    assert.deepEqual(markerCardTarget('place:b', items, days, places)?.scheduled, {
      isoDate: '2026-12-07',
      time: undefined,
    });
  });

  it('the hotel pin, a block and a gone item or place open nothing', () => {
    assert.equal(markerCardTarget('hotel', items, days, places), null);
    assert.equal(markerCardTarget('block:r', items, days, places), null);
    assert.equal(markerCardTarget('place:zzz', items, days, places), null);
    const withoutPlace = [place('ghost', 0, 0, '10:00')];
    assert.equal(markerCardTarget('place:ghost', withoutPlace, days, places), null);
  });

  it('opens the card the same way as the schedule panel (same day and time)', () => {
    const item = items[0];
    assert.deepEqual(
      markerCardTarget('place:a', items, days, places)?.scheduled,
      scheduledOf(item, days),
    );
    // A day that left the trip: no day and time (as in the panel).
    assert.equal(scheduledOf({ dayIndex: 5, time: '10:00' }, days), undefined);
  });
});
