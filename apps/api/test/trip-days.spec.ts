import { tripDayCount } from '../src/schedule/trip-days';

describe('tripDayCount (unit)', () => {
  it.each([
    ['same day', '2026-12-10', '2026-12-10', 1],
    ['a week', '2026-12-10', '2026-12-16', 7],
    ['across a month end', '2026-01-30', '2026-02-02', 4],
    ['across a year end', '2026-12-30', '2027-01-02', 4],
    ['a leap day', '2028-02-28', '2028-03-01', 3],
    ['reversed', '2026-12-10', '2026-12-09', 0],
    ['invalid', 'not a date', '2026-12-09', 0],
  ])('%s', (_label, start, end, days) => {
    expect(tripDayCount(start, end)).toBe(days);
  });

  it('uses the UTC date parts (stored midnight UTC), whatever the time of day', () => {
    expect(tripDayCount(new Date('2026-12-10T00:00:00Z'), new Date('2026-12-12T23:59:00Z'))).toBe(
      3,
    );
    expect(tripDayCount(new Date('2026-12-10T23:30:00Z'), new Date('2026-12-11T00:30:00Z'))).toBe(
      2,
    );
  });
});
