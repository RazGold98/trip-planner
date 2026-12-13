import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CreateTripBody } from '../src/api/trips.ts';
import {
  checkDestination,
  hotelSearchCenter,
  isDestinationChange,
} from '../src/utils/destination-form.ts';
import { toDateInput, toUpdateBody } from '../src/utils/trip-edit.ts';

/** A stored trip as GET /trips/:id returns it (the fields the edit form reads). */
const stored = {
  destinationCity: 'רומא',
  destinationCountry: 'איטליה',
  destinationPlaceId: 'city-1',
  destinationLat: 41.9,
  destinationLng: 12.5,
  hotelName: 'Hotel Roma',
  hotelAddress: 'Via Roma 1',
  googlePlaceId: 'hotel-1',
  startDate: '2026-12-01T00:00:00.000Z',
  endDate: '2026-12-07T00:00:00.000Z',
  purposes: ['solo', 'friends_party_trip'],
  interests: ['museums'],
};

const body = (over: Partial<CreateTripBody> = {}): CreateTripBody => ({
  destinationCity: stored.destinationCity,
  destinationCountry: stored.destinationCountry,
  hotelName: stored.hotelName,
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  purposes: stored.purposes,
  interests: stored.interests,
  ...over,
});

describe('edit page (TripForm)', () => {
  it('prefills the date inputs from the stored dates', () => {
    assert.equal(toDateInput(stored.startDate), '2026-12-01');
    assert.equal(toDateInput(stored.endDate), '2026-12-07');
  });

  it('an untouched destination is kept: not sent, and hotels are searched around it', () => {
    const check = checkDestination({
      text: stored.destinationCity,
      country: '',
      picked: null,
      fallback: false,
      initial: stored,
    });
    assert.deepEqual(check, { ok: true, mode: 'unchanged' });
    const update = toUpdateBody(body(), true);
    assert.equal('destinationCity' in update, false);
    assert.equal('destinationCountry' in update, false);
    assert.deepEqual(hotelSearchCenter({ picked: null, unchanged: true, stored }), {
      lat: 41.9,
      lng: 12.5,
    });
  });

  it('picking another city is a change (the form clears the hotel); the same city is not', () => {
    assert.equal(isDestinationChange(stored.destinationPlaceId, 'city-2'), true);
    assert.equal(isDestinationChange(stored.destinationPlaceId, 'city-1'), false);
  });

  it('saving: emptied optional fields are sent as "" so the server removes them', () => {
    assert.deepEqual(toUpdateBody(body()), {
      ...body(),
      hotelAddress: '',
      notes: '',
      googlePlaceId: '',
      arrivalTime: '',
      departureTime: '',
    });
    const kept = toUpdateBody(body({ hotelAddress: 'Via Roma 1', googlePlaceId: 'hotel-1' }));
    assert.equal(kept.hotelAddress, 'Via Roma 1');
    assert.equal(kept.googlePlaceId, 'hotel-1');
  });

  it('keeps the "solo" and "friends" purposes as they are', () => {
    assert.deepEqual(toUpdateBody(body({ purposes: ['solo'] })).purposes, ['solo']);
    assert.deepEqual(toUpdateBody(body({ purposes: ['friends', 'family'] })).purposes, [
      'friends',
      'family',
    ]);
  });
});
