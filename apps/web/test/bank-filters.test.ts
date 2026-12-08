import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  byRating,
  countBy,
  filterByRating,
  isBankSort,
  isMinRating,
  passesMinRating,
  sortPlaces,
} from '../src/utils/bank-filters.ts';

type P = {
  id: string;
  category: string;
  rating?: number;
  userRatingCount?: number;
  distanceMeters: number;
};

const places: P[] = [
  { id: 'a', category: 'museums', rating: 4.2, userRatingCount: 100, distanceMeters: 900 },
  { id: 'b', category: 'restaurants', distanceMeters: 100 },
  { id: 'c', category: 'museums', rating: 4.7, userRatingCount: 10, distanceMeters: 500 },
  { id: 'd', category: 'parks', rating: 3.9, userRatingCount: 50, distanceMeters: 300 },
  { id: 'e', category: 'restaurants', rating: 4.5, userRatingCount: 5, distanceMeters: 700 },
];
const ids = (list: readonly P[]) => list.map((p) => p.id);

describe('passesMinRating / filterByRating', () => {
  it('"all" keeps every place, unrated ones included', () => {
    assert.deepEqual(ids(filterByRating(places, 'all')), ['a', 'b', 'c', 'd', 'e']);
  });

  it('a minimum hides lower and unrated places', () => {
    assert.deepEqual(ids(filterByRating(places, '4')), ['a', 'c', 'e']);
    assert.deepEqual(ids(filterByRating(places, '4.5')), ['c', 'e']);
    assert.equal(passesMinRating({}, '4'), false);
    assert.equal(passesMinRating({}, 'all'), true);
  });

  it('the threshold itself passes', () => {
    assert.equal(passesMinRating({ rating: 4 }, '4'), true);
    assert.equal(passesMinRating({ rating: 4.5 }, '4.5'), true);
    assert.equal(passesMinRating({ rating: 4.49 }, '4.5'), false);
  });

  it('returns a new array and leaves the input alone', () => {
    const copy = [...places];
    const out = filterByRating(places, 'all');
    assert.notEqual(out, places);
    assert.deepEqual(places, copy);
  });
});

describe('sortPlaces', () => {
  it('"default" keeps the loaded order', () => {
    assert.deepEqual(ids(sortPlaces(places, 'default')), ['a', 'b', 'c', 'd', 'e']);
  });

  it('"distance" puts the nearest first', () => {
    assert.deepEqual(ids(sortPlaces(places, 'distance')), ['b', 'd', 'c', 'e', 'a']);
  });

  it('"rating" puts the best first and unrated places last', () => {
    assert.deepEqual(ids(sortPlaces(places, 'rating')), ['c', 'e', 'a', 'd', 'b']);
  });

  it('equal ratings: more ratings first, then nearer', () => {
    const tie: P[] = [
      { id: 'x', category: 'm', rating: 4.5, userRatingCount: 10, distanceMeters: 50 },
      { id: 'y', category: 'm', rating: 4.5, userRatingCount: 90, distanceMeters: 900 },
      { id: 'z', category: 'm', rating: 4.5, userRatingCount: 90, distanceMeters: 100 },
    ];
    assert.deepEqual(ids([...tie].sort(byRating)), ['z', 'y', 'x']);
  });

  it('does not change the input', () => {
    const copy = [...places];
    sortPlaces(places, 'rating');
    sortPlaces(places, 'distance');
    assert.deepEqual(places, copy);
  });
});

describe('countBy', () => {
  const order = ['museums', 'parks', 'restaurants'];

  it('counts every place when nothing is filtered', () => {
    assert.deepEqual(
      countBy(places, (p) => p.category, order),
      [
        ['museums', 2],
        ['parks', 1],
        ['restaurants', 2],
      ],
    );
  });

  it('counts follow the filtered list, and an emptied chip stays with 0', () => {
    const rated = filterByRating(places, '4.5');
    assert.deepEqual(
      countBy(places, (p) => p.category, order, rated),
      [
        ['museums', 1],
        ['parks', 0],
        ['restaurants', 1],
      ],
    );
  });

  it('unknown keys go last; missing keys are skipped', () => {
    const list = [
      { k: 'zzz' },
      { k: undefined as string | undefined },
      { k: 'parks' },
      { k: 'zzz' },
    ];
    assert.deepEqual(
      countBy(list, (x) => x.k, order),
      [
        ['parks', 1],
        ['zzz', 2],
      ],
    );
  });
});

describe('select value guards', () => {
  it('accepts only known values', () => {
    assert.equal(isMinRating('4.5'), true);
    assert.equal(isMinRating('3'), false);
    assert.equal(isBankSort('rating'), true);
    assert.equal(isBankSort('name'), false);
  });
});
