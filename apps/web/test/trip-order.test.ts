import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countdownText,
  daysUntil,
  featuredTrip,
  localToday,
  orderTrips,
  tripLength,
  tripLengthText,
  tripTiming,
} from '../src/utils/trip-order.ts';

const trip = (id: string, start: string, end: string) => ({
  id,
  startDate: `${start}T00:00:00.000Z`,
  endDate: `${end}T00:00:00.000Z`,
});
const TODAY = '2026-12-13';

describe('tripTiming', () => {
  it('upcoming, current (first and last day included) and past', () => {
    assert.equal(tripTiming(trip('a', '2026-12-27', '2027-01-02'), TODAY), 'upcoming');
    assert.equal(tripTiming(trip('a', '2026-12-13', '2026-12-20'), TODAY), 'current');
    assert.equal(tripTiming(trip('a', '2026-12-10', '2026-12-13'), TODAY), 'current');
    assert.equal(tripTiming(trip('a', '2026-12-01', '2026-12-12'), TODAY), 'past');
  });
});

describe('orderTrips', () => {
  it('current first, then upcoming soonest first, then past most recent first', () => {
    const trips = [
      trip('past-old', '2026-01-01', '2026-01-05'),
      trip('later', '2027-03-01', '2027-03-05'),
      trip('past-recent', '2026-11-01', '2026-11-05'),
      trip('soon', '2026-12-27', '2027-01-02'),
      trip('now', '2026-12-10', '2026-12-15'),
    ];
    assert.deepEqual(
      orderTrips(trips, TODAY).map((t) => t.id),
      ['now', 'soon', 'later', 'past-recent', 'past-old'],
    );
  });

  it('keeps the server order for the same start date', () => {
    const trips = [trip('b', '2027-01-01', '2027-01-03'), trip('a', '2027-01-01', '2027-01-05')];
    assert.deepEqual(
      orderTrips(trips, TODAY).map((t) => t.id),
      ['b', 'a'],
    );
  });
});

describe('featuredTrip', () => {
  it('is the first trip that is not over', () => {
    const ordered = orderTrips(
      [trip('past', '2026-01-01', '2026-01-05'), trip('soon', '2026-12-27', '2027-01-02')],
      TODAY,
    );
    assert.equal(featuredTrip(ordered, TODAY)?.id, 'soon');
  });

  it('is none when every trip is over', () => {
    assert.equal(featuredTrip([trip('past', '2026-01-01', '2026-01-05')], TODAY), null);
  });
});

describe('countdownText', () => {
  it('counts the days to the start', () => {
    assert.equal(countdownText(trip('a', '2026-12-27', '2027-01-02'), TODAY), 'בעוד 14 יום');
    assert.equal(countdownText(trip('a', '2026-12-14', '2026-12-20'), TODAY), 'מחר');
    assert.equal(countdownText(trip('a', '2026-12-15', '2026-12-20'), TODAY), 'בעוד יומיים');
  });

  it('"עכשיו" during the trip, nothing after it', () => {
    assert.equal(countdownText(trip('a', '2026-12-13', '2026-12-20'), TODAY), 'עכשיו');
    assert.equal(countdownText(trip('a', '2026-12-01', '2026-12-05'), TODAY), null);
  });

  it('crosses a month and a year', () => {
    assert.equal(daysUntil(trip('a', '2027-01-02', '2027-01-03'), '2026-12-31'), 2);
  });
});

describe('length and today', () => {
  it('tripLength counts both ends', () => {
    assert.equal(tripLength(trip('a', '2026-12-27', '2027-01-02')), 7);
    assert.equal(tripLength(trip('a', '2026-12-27', '2026-12-27')), 1);
  });

  it('tripLengthText', () => {
    assert.equal(tripLengthText(1), 'יום אחד');
    assert.equal(tripLengthText(2), 'יומיים');
    assert.equal(tripLengthText(7), '7 ימים');
  });

  it('localToday uses the local calendar day', () => {
    assert.equal(localToday(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
  });
});
