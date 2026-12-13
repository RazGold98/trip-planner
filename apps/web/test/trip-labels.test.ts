import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { interestLabel, purposeLabel } from '../src/i18n/trip-labels.ts';

describe('trip labels', () => {
  it('the new purposes have Hebrew labels', () => {
    assert.equal(purposeLabel('friends'), 'חברים');
    assert.equal(purposeLabel('solo'), 'לבד');
  });

  it('existing purposes keep their labels (friends_party_trip is separate)', () => {
    assert.equal(purposeLabel('couples_getaway'), 'חופשה זוגית');
    assert.equal(purposeLabel('family'), 'משפחה');
    assert.equal(purposeLabel('friends_party_trip'), 'טיול חברים למסיבות');
  });

  it('an unknown key falls back to the raw key', () => {
    assert.equal(purposeLabel('skydiving'), 'skydiving');
    assert.equal(interestLabel('golf'), 'golf');
  });
});
