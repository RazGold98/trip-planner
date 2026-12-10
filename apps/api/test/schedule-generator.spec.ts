import { haversineMeters, offsetMeters, type LatLng } from '../src/places/geo';
import type { HoursPeriod } from '../src/places/place-details.service';
import {
  DAY_TEMPLATE,
  generateSchedule,
  type GeneratedItem,
  type GeneratorInput,
  type GeneratorPlace,
  LEAVE_FOR_AIRPORT_TITLE,
  ratingFactor,
  seededRandom,
  slotsForDay,
  TRAVEL_TO_HOTEL_MINUTES,
  TRAVEL_TO_HOTEL_TITLE,
} from '../src/schedule-generator/schedule-generator';
import { tripDates } from '../src/schedule-generator/schedule-generator.service';
import { weekdayOf } from '../src/telegram-agent/opening-hours';
import type { TripInterest } from '../src/trips/trip-options';

const HOTEL: LatLng = { lat: 41.9028, lng: 12.4964 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** `count` places of a category scattered up to `spread` meters around the hotel (fixed layout). */
function placesOf(
  category: TripInterest,
  count: number,
  spread = 2500,
  extra: Partial<GeneratorPlace> = {},
): GeneratorPlace[] {
  const random = seededRandom(category.length * 7919 + count);
  return Array.from({ length: count }, (_, i) => {
    const at = offsetMeters(HOTEL, (random() * 2 - 1) * spread, (random() * 2 - 1) * spread);
    return {
      id: `${category}-${String(i).padStart(2, '0')}`,
      category,
      ...at,
      rating: i % 3 === 0 ? undefined : 3.8 + (i % 5) * 0.25,
      ...extra,
    };
  });
}

/** A rich bank: every group has plenty of places. */
const BANK: GeneratorPlace[] = [
  ...placesOf('coffee_and_cafes', 14),
  ...placesOf('restaurants', 20),
  ...placesOf('street_food', 8),
  ...placesOf('museums', 10),
  ...placesOf('wine_tasting', 5),
  ...placesOf('bars_and_cocktails', 10),
  ...placesOf('live_music', 5),
];

const base = (extra: Partial<GeneratorInput> = {}): GeneratorInput => ({
  dates: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'],
  arrivalTime: '12:00',
  departureTime: '18:00',
  hotel: HOTEL,
  places: BANK,
  interests: ['museums', 'restaurants'],
  seed: 42,
  ...extra,
});

const day = (items: GeneratedItem[], dayIndex: number) =>
  items.filter((item) => item.dayIndex === dayIndex).sort((a, b) => a.order - b.order);
const placeIds = (items: GeneratedItem[]) =>
  items.flatMap((item) => (item.kind === 'place' ? [item.placeId] : []));
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const byId = new Map(BANK.map((place) => [place.id, place]));
const categoryOf = (item: GeneratedItem) =>
  item.kind === 'place' ? byId.get(item.placeId)?.category : undefined;

describe('generateSchedule', () => {
  it('a normal day follows the template: cafe, lunch, nap, afternoon, dinner, evening', () => {
    const { items } = generateSchedule(base());
    const middle = day(items, 1);
    expect(middle.map((item) => item.time)).toEqual([
      '09:30',
      '13:30',
      '15:30',
      '17:00',
      '20:00',
      '22:00',
    ]);
    expect(middle.map((item) => item.order)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(middle[2]).toMatchObject({ kind: 'block', blockType: 'NAP' });
    expect(categoryOf(middle[0])).toBe('coffee_and_cafes');
    expect(['restaurants', 'street_food']).toContain(categoryOf(middle[1]));
    expect(categoryOf(middle[4])).toBe('restaurants');
    expect(['bars_and_cocktails', 'live_music']).toContain(categoryOf(middle[5]));
    for (const item of items) expect(item.itemId).toMatch(UUID);
  });

  /** No two REST / NAP blocks within 3 hours, on any day. */
  const expectRestsSpaced = (items: GeneratedItem[]) => {
    const rests = items.filter(
      (item) => item.kind === 'block' && (item.blockType === 'REST' || item.blockType === 'NAP'),
    );
    for (const a of rests) {
      for (const b of rests) {
        if (a !== b && a.dayIndex === b.dayIndex) {
          expect(Math.abs(minutes(a.time) - minutes(b.time))).toBeGreaterThanOrEqual(180);
        }
      }
    }
  };
  const timeline = (items: GeneratedItem[], dayIndex = 0) =>
    day(items, dayIndex).map((item) =>
      item.kind === 'place' ? `${item.time} place` : `${item.time} ${item.blockType}`,
    );

  it.each([
    [
      '12:00',
      [
        '12:00 AIRPORT_ARRIVAL',
        '12:30 CUSTOM',
        '14:30 place',
        '17:00 place',
        '20:00 place',
        '22:00 place',
      ],
    ],
    [
      '09:00',
      [
        '09:00 AIRPORT_ARRIVAL',
        '09:30 CUSTOM',
        '13:30 place',
        '17:00 place',
        '20:00 place',
        '22:00 place',
      ],
    ],
    ['15:00', ['15:00 AIRPORT_ARRIVAL', '15:30 CUSTOM', '20:00 place', '22:00 place']],
    ['18:00', ['18:00 AIRPORT_ARRIVAL', '18:30 CUSTOM', '20:30 place', '22:00 place']],
    ['19:30', ['19:30 AIRPORT_ARRIVAL', '20:00 CUSTOM', '22:00 place']],
    ['20:00', ['20:00 AIRPORT_ARRIVAL', '20:30 CUSTOM', '22:30 place']],
  ])(
    'arrival day at %s: travel to the hotel, no rest or nap, nothing before landing + 2:30',
    (arrival, expected) => {
      const { items } = generateSchedule(base({ arrivalTime: arrival }));
      expect(timeline(items)).toEqual(expected);
      expectRestsSpaced(items);
      const first = day(items, 0);
      expect(first[1]).toMatchObject({
        kind: 'block',
        blockType: 'CUSTOM',
        title: TRAVEL_TO_HOTEL_TITLE,
        time: toTime(minutes(arrival) + TRAVEL_TO_HOTEL_MINUTES),
      });
      expect(
        first.some(
          (item) =>
            item.kind === 'block' && (item.blockType === 'NAP' || item.blockType === 'REST'),
        ),
      ).toBe(false);
      for (const item of first.filter((i) => i.kind === 'place')) {
        expect(minutes(item.time)).toBeGreaterThanOrEqual(minutes(arrival) + 150);
      }
      // No breakfast cafe; the first meal comes from the lunch (or dinner) places.
      const firstPlace = first.find((item) => item.kind === 'place');
      expect(['restaurants', 'street_food']).toContain(categoryOf(firstPlace!));
    },
  );

  it('the arrival-day timeline for 12:00 with seed 42 (the report example)', () => {
    const { items } = generateSchedule(base({ arrivalTime: '12:00', seed: 42 }));
    const first = day(items, 0).map((item) =>
      item.kind === 'place'
        ? `${item.time} ${categoryOf(item)} (${item.placeId})`
        : `${item.time} ${item.blockType}`,
    );
    expect(first).toEqual([
      '12:00 AIRPORT_ARRIVAL',
      '12:30 CUSTOM',
      '14:30 restaurants (restaurants-14)',
      '17:00 coffee_and_cafes (coffee_and_cafes-12)',
      '20:00 restaurants (restaurants-16)',
      '22:00 bars_and_cocktails (bars_and_cocktails-08)',
    ]);
  });

  it('middle days keep the nap, and rests are spaced on every day', () => {
    for (const seed of [1, 2, 3]) {
      const { items } = generateSchedule(base({ seed }));
      expectRestsSpaced(items);
      expect(day(items, 1).find((item) => item.time === '15:30')).toMatchObject({
        blockType: 'NAP',
      });
    }
  });

  it('last day: only slots that end 4 hours before the flight, and "יציאה לשדה" 3 hours before', () => {
    const { items } = generateSchedule(base({ departureTime: '18:00' }));
    const last = day(items, 3);
    expect(last.map((item) => item.time)).toEqual(['09:30', '15:00']);
    expect(last[1]).toMatchObject({
      kind: 'block',
      blockType: 'CUSTOM',
      title: LEAVE_FOR_AIRPORT_TITLE,
    });

    const lateFlight = day(generateSchedule(base({ departureTime: '23:30' })).items, 3);
    expect(lateFlight.map((item) => item.time)).toEqual([
      '09:30',
      '13:30',
      '15:30',
      '17:00',
      '20:30',
    ]);
    const earlyFlight = day(generateSchedule(base({ departureTime: '08:00' })).items, 3);
    expect(earlyFlight.map((item) => item.time)).toEqual(['05:00']);
  });

  it('no landing time: an assumed 12:00 landing, the travel block at 12:30, 18:00 departure', () => {
    const explicit = generateSchedule(base({ arrivalTime: '12:00', departureTime: '18:00' }));
    for (const arrivalTime of [null, undefined, '']) {
      const withDefaults = generateSchedule(base({ arrivalTime, departureTime: undefined }));
      expect(timeline(withDefaults.items)).toEqual([
        '12:00 AIRPORT_ARRIVAL',
        '12:30 CUSTOM',
        '14:30 place',
        '17:00 place',
        '20:00 place',
        '22:00 place',
      ]);
      expect(withDefaults).toEqual(explicit);
    }
  });

  it('a landing just before midnight: the travel block stays on day 1 (23:59)', () => {
    const { items } = generateSchedule(base({ arrivalTime: '23:45' }));
    expect(timeline(items)).toEqual(['23:45 AIRPORT_ARRIVAL', '23:59 CUSTOM']);
  });

  it('the travel title fits a block title (40 characters) and is only on day 1', () => {
    expect(TRAVEL_TO_HOTEL_TITLE.length).toBeLessThanOrEqual(40);
    const { items } = generateSchedule(base());
    const travel = items.filter(
      (item) => item.kind === 'block' && item.title === TRAVEL_TO_HOTEL_TITLE,
    );
    expect(travel.map((item) => item.dayIndex)).toEqual([0]);
    const leave = items.filter(
      (item) => item.kind === 'block' && item.title === LEAVE_FOR_AIRPORT_TITLE,
    );
    expect(leave.map((item) => item.dayIndex)).toEqual([3]);
  });

  it('a one-day trip applies both rules', () => {
    const { items } = generateSchedule(
      base({ dates: ['2026-12-01'], arrivalTime: '07:00', departureTime: '23:00' }),
    );
    const only = day(items, 0);
    expect(only.map((item) => [item.time, item.kind])).toEqual([
      ['07:00', 'block'],
      ['07:30', 'block'],
      ['13:30', 'place'],
      ['17:00', 'place'],
      ['20:00', 'block'],
    ]);
    expectRestsSpaced(items);
    expect(only.at(-1)).toMatchObject({ blockType: 'CUSTOM', title: LEAVE_FOR_AIRPORT_TITLE });
  });

  it('a two-day trip has a first day and a last day only', () => {
    const { items } = generateSchedule(base({ dates: ['2026-12-01', '2026-12-02'] }));
    expect(new Set(items.map((item) => item.dayIndex))).toEqual(new Set([0, 1]));
    expect(day(items, 0)[0]).toMatchObject({ blockType: 'AIRPORT_ARRIVAL' });
    expect(day(items, 1).at(-1)).toMatchObject({ blockType: 'CUSTOM' });
    expectRestsSpaced(items);
    const ids = placeIds(items);
    expect(new Set(ids).size).toBe(ids.length);
    expect(generateSchedule(base({ dates: ['2026-12-01', '2026-12-02'] }))).toEqual(
      generateSchedule(base({ dates: ['2026-12-01', '2026-12-02'] })),
    );
  });

  it('never uses a place twice in the trip', () => {
    for (const seed of [1, 2, 3, 99, 12345]) {
      const ids = placeIds(
        generateSchedule(
          base({ seed, dates: tripDates(new Date('2026-12-01'), new Date('2026-12-08')) }),
        ).items,
      );
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('borrows from the closest group, skips when nothing is left, and never fails', () => {
    // No cafes: the 09:30 slot borrows from the afternoon places (museums here).
    const noCafes = generateSchedule(
      base({ places: [...placesOf('museums', 6), ...placesOf('restaurants', 6)] }),
    );
    expect(categoryOf(day(noCafes.items, 1)[0]) ?? 'museums').toBe('museums');
    expect(noCafes.stats.borrowed).toBeGreaterThan(0);

    // Three places for a four-day trip: most slots are skipped, the result is still valid.
    const tiny = generateSchedule(base({ places: placesOf('restaurants', 3) }));
    expect(placeIds(tiny.items)).toHaveLength(3);
    expect(tiny.stats.filled).toBe(3);
    expect(tiny.stats.skipped).toBeGreaterThan(0);

    const none = generateSchedule(base({ places: [] }));
    expect(placeIds(none.items)).toEqual([]);
    expect(none.items.some((item) => item.kind === 'block')).toBe(true);
  });

  it('leaves out a place that is closed at the slot time; unknown hours are allowed', () => {
    const date = '2026-12-02';
    const weekday = weekdayOf(date);
    // Open 08:00-12:00 only: fine for 09:30 coffee; closed at 20:00 dinner.
    const morningOnly: HoursPeriod[] = [
      { open: { day: weekday, hour: 8, minute: 0 }, close: { day: weekday, hour: 12, minute: 0 } },
    ];
    const cafe = {
      id: 'cafe-hours',
      category: 'coffee_and_cafes',
      ...HOTEL,
      periods: morningOnly,
    } as const;
    const restaurantClosed = {
      id: 'rest-closed',
      category: 'restaurants',
      ...HOTEL,
      periods: morningOnly,
    } as const;
    const restaurantUnknown = {
      id: 'rest-unknown',
      category: 'restaurants',
      ...offsetMeters(HOTEL, 300, 0),
    } as const;
    const result = generateSchedule(
      base({
        dates: ['2026-12-01', date, '2026-12-03'],
        places: [cafe, restaurantClosed, restaurantUnknown],
        seed: 5,
      }),
    );
    const middle = day(result.items, 1);
    expect(middle.find((item) => item.time === '09:30')).toMatchObject({ placeId: 'cafe-hours' });
    // Lunch 13:30 and dinner 20:00: the closed restaurant never fits; the unknown one does.
    const meals = middle.filter((item) => item.kind === 'place' && item.time !== '09:30');
    expect(placeIds(meals)).not.toContain('rest-closed');
    expect(placeIds(result.items)).toContain('rest-unknown');
    expect(result.stats.hoursChecked).toBe(true);
    expect(result.stats.placesWithHours).toBe(2);
    expect(result.stats.closedSkips).toBeGreaterThan(0);
    // Only the placed items without hours are counted (the unknown restaurant, each time).
    const placed = result.items.filter((item) => item.kind === 'place');
    expect(result.stats.unknownHours).toBe(
      placed.filter((item) => item.kind === 'place' && item.placeId === 'rest-unknown').length,
    );
    expect(result.stats.unknownHours).toBeLessThan(placed.length);
  });

  it('says when no hours were known', () => {
    const { stats } = generateSchedule(base());
    expect(stats.hoursChecked).toBe(false);
    expect(stats.placesWithHours).toBe(0);
  });

  it('counts every placed item as unknown hours when no hours were known', () => {
    const { items, stats } = generateSchedule(base());
    const placed = items.filter((item) => item.kind === 'place').length;
    expect(placed).toBeGreaterThan(0);
    expect(stats.unknownHours).toBe(placed);
  });

  it('is deterministic for a seed, and different seeds give different schedules', () => {
    expect(generateSchedule(base({ seed: 7 }))).toEqual(generateSchedule(base({ seed: 7 })));
    const ids = new Set(
      [1, 2, 3, 4, 5].map((seed) => placeIds(generateSchedule(base({ seed })).items).join(',')),
    );
    expect(ids.size).toBeGreaterThan(1);
  });

  it('excludePlaceIds lowers repeats of the current schedule', () => {
    let repeatsWithout = 0;
    let repeatsWith = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      const current = placeIds(generateSchedule(base({ seed })).items);
      const plain = placeIds(generateSchedule(base({ seed: seed + 1000 })).items);
      const avoiding = placeIds(
        generateSchedule(base({ seed: seed + 1000, excludePlaceIds: current })).items,
      );
      repeatsWithout += plain.filter((id) => current.includes(id)).length;
      repeatsWith += avoiding.filter((id) => current.includes(id)).length;
    }
    expect(repeatsWith).toBeLessThan(repeatsWithout * 0.6);
  });

  it('keeps each day close together: shorter hops than a random pick', () => {
    const hops = (ids: string[][]) => {
      const lengths = ids.flatMap((dayIds) =>
        dayIds.slice(1).map((id, i) => haversineMeters(byId.get(dayIds[i])!, byId.get(id)!)),
      );
      return lengths.reduce((sum, d) => sum + d, 0) / lengths.length;
    };
    const generated: string[][] = [];
    const randomDays: string[][] = [];
    for (let seed = 1; seed <= 20; seed += 1) {
      const { items } = generateSchedule(base({ seed }));
      for (const dayIndex of [1, 2]) {
        const ids = placeIds(day(items, dayIndex));
        generated.push(ids);
        // Baseline: the same number of places, drawn at random from the bank.
        const random = seededRandom(seed * 31 + dayIndex);
        const pool = [...BANK];
        randomDays.push(ids.map(() => pool.splice(Math.floor(random() * pool.length), 1)[0].id));
      }
    }
    expect(hops(generated)).toBeLessThan(hops(randomDays) * 0.75);
  });

  it('skips hops over 3 km while a closer place exists', () => {
    const near = placesOf('restaurants', 5, 500);
    const far = placesOf('bars_and_cocktails', 3, 300).map((place, i) => ({
      ...place,
      id: `far-bar-${i}`,
      ...offsetMeters(HOTEL, 9000, 0),
    }));
    const close = placesOf('bars_and_cocktails', 5, 300);
    const { items } = generateSchedule(
      base({ places: [...near, ...placesOf('coffee_and_cafes', 6, 500), ...far, ...close] }),
    );
    expect(placeIds(items).filter((id) => id.startsWith('far-bar'))).toEqual([]);
  });

  it('stays within 60 items on a long trip', () => {
    const dates = tripDates(new Date('2026-12-01'), new Date('2026-12-20'));
    const { items, stats } = generateSchedule(base({ dates }));
    expect(items.length).toBeLessThanOrEqual(60);
    expect(stats.droppedForLimit).toBeGreaterThan(0);
    for (let d = 0; d < dates.length; d += 1) expect(day(items, d).length).toBeLessThanOrEqual(15);
  });
});

describe('generator helpers', () => {
  it('ratingFactor: unrated is neutral, better ratings weigh more', () => {
    expect(ratingFactor(undefined)).toBe(1);
    expect(ratingFactor(4.5)).toBeGreaterThan(ratingFactor(4));
    expect(ratingFactor(1)).toBe(0.3);
  });

  it('slotsForDay applies the arrival and departure rules', () => {
    const all = slotsForDay(false, false, 0, 0);
    expect(all).toHaveLength(DAY_TEMPLATE.length);
    expect(slotsForDay(true, false, 21 * 60, 0)).toEqual([]);
  });

  it('tripDates lists every day', () => {
    expect(tripDates(new Date('2026-12-30'), new Date('2027-01-02'))).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ]);
  });
});
