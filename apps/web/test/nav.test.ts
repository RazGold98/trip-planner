import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { navStateFor } from '../src/utils/nav.ts';

describe('navStateFor', () => {
  it('marks the home page', () => {
    assert.deepEqual(navStateFor('/'), { active: 'home' });
    assert.deepEqual(navStateFor(''), { active: 'home' });
  });

  it('marks the new trip form (not as a trip id)', () => {
    assert.deepEqual(navStateFor('/trips/new'), { active: 'new' });
    assert.deepEqual(navStateFor('/trips/new/'), { active: 'new' });
  });

  it('marks a trip and its edit page, with the trip id', () => {
    assert.deepEqual(navStateFor('/trips/65f0abc'), { active: 'trip', tripId: '65f0abc' });
    assert.deepEqual(navStateFor('/trips/65f0abc/edit'), { active: 'trip', tripId: '65f0abc' });
  });

  it('marks nothing elsewhere', () => {
    assert.deepEqual(navStateFor('/login'), { active: null });
    assert.deepEqual(navStateFor('/trips/a/b/c'), { active: null });
  });
});

describe('navStateFor: the new-trip wizard', () => {
  it('"new" stays active on every wizard step (the step is in ?step=, not the path)', () => {
    for (const step of ['', '?step=1', '?step=5']) {
      const { pathname } = new URL(`https://example.test/trips/new${step}`);
      assert.deepEqual(navStateFor(pathname), { active: 'new' });
    }
  });
});
