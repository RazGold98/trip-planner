import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chunk, idsNeedingDescription } from '../src/utils/descriptions.ts';

describe('idsNeedingDescription', () => {
  it('skips answered and already requested ids, keeps order, removes duplicates', () => {
    assert.deepEqual(
      idsNeedingDescription(['a', 'b', 'c', 'b', 'd', 'e'], new Set(['a']), new Set(['d'])),
      ['b', 'c', 'e'],
    );
  });

  it('returns nothing when everything is known', () => {
    assert.deepEqual(idsNeedingDescription(['a', 'b'], new Set(['a']), new Set(['b'])), []);
    assert.deepEqual(idsNeedingDescription([], new Set(), new Set()), []);
  });
});

describe('chunk', () => {
  it('splits into chunks of the given size, the last one shorter', () => {
    assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    assert.deepEqual(
      chunk(
        Array.from({ length: 40 }, (_, i) => i),
        15,
      ).map((c) => c.length),
      [15, 15, 10],
    );
  });

  it('handles empty lists and bad sizes', () => {
    assert.deepEqual(chunk([], 15), []);
    assert.deepEqual(chunk(['a', 'b'], 0), [['a'], ['b']]);
  });
});
