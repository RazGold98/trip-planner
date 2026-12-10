import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hotelSearchQuery } from '../src/utils/hotel-search.ts';

const SESSION = '3f1c2a7e-8b4d-4c1a-9e2f-6d5b4a3c2b1a';

describe('hotelSearchQuery (the hotel autocomplete URL)', () => {
  it('carries the destination center as lat and lng', () => {
    const params = new URLSearchParams(
      hotelSearchQuery('ams', SESSION, { lat: 52.3676, lng: 4.9041 }),
    );
    assert.equal(params.get('input'), 'ams');
    assert.equal(params.get('sessionToken'), SESSION);
    assert.equal(params.get('lang'), 'he');
    assert.equal(params.get('lat'), '52.3676');
    assert.equal(params.get('lng'), '4.9041');
  });

  it('carries no lat or lng without a center', () => {
    const params = new URLSearchParams(hotelSearchQuery('ams', SESSION, null));
    assert.equal(params.has('lat'), false);
    assert.equal(params.has('lng'), false);
  });
});
