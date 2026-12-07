import type { HoursPeriod } from '../src/places/place-details.service';
import {
  ALL_DAY_TEXT,
  checkOpeningHours,
  parseTime,
  weekdayOf,
} from '../src/telegram-agent/opening-hours';

const SUN = 0;
const MON = 1;
const TUE = 2;
const FRI = 5;
const SAT = 6;

const period = (openDay: number, open: string, closeDay: number, close: string): HoursPeriod => {
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  return {
    open: { day: openDay, hour: oh, minute: om },
    close: { day: closeDay, hour: ch, minute: cm },
  };
};
const everyDay = (open: string, close: string, nextDay = false) =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => period(d, open, nextDay ? (d + 1) % 7 : d, close));

describe('checkOpeningHours', () => {
  const museum = [TUE, 3, 4, 5, 6, SUN].map((d) => period(d, '09:00', d, '18:00'));

  it('open inside a period, with the closing time', () => {
    expect(checkOpeningHours(museum, TUE, '10:00')).toEqual({
      status: 'open',
      hoursThatDay: ['09:00–18:00'],
      closesAt: '18:00',
    });
  });

  it('opens at the exact opening minute and closes at the exact closing minute', () => {
    expect(checkOpeningHours(museum, TUE, '09:00').status).toBe('open');
    expect(checkOpeningHours(museum, TUE, '18:00').status).toBe('closed');
    expect(checkOpeningHours(museum, TUE, '08:59')).toEqual({
      status: 'closed',
      hoursThatDay: ['09:00–18:00'],
      opensAt: '09:00',
    });
  });

  it('closes_soon within the last hour (60 minutes included)', () => {
    expect(checkOpeningHours(museum, TUE, '17:00').status).toBe('closes_soon');
    expect(checkOpeningHours(museum, TUE, '17:59').status).toBe('closes_soon');
    expect(checkOpeningHours(museum, TUE, '16:59').status).toBe('open');
  });

  it('closed all day on a day without periods', () => {
    expect(checkOpeningHours(museum, MON, '12:00')).toEqual({ status: 'closed', hoursThatDay: [] });
  });

  it('overnight hours: open after midnight on the next weekday, closing time past midnight', () => {
    const bar = everyDay('18:00', '02:00', true);
    expect(checkOpeningHours(bar, TUE, '23:30')).toEqual({
      status: 'open',
      hoursThatDay: ['18:00–02:00'],
      closesAt: '02:00',
    });
    // 01:00 on Wednesday belongs to Tuesday's period.
    expect(checkOpeningHours(bar, 3, '01:00')).toMatchObject({
      status: 'closes_soon',
      closesAt: '02:00',
    });
    expect(checkOpeningHours(bar, 3, '02:00').status).toBe('closed');
    expect(checkOpeningHours(bar, 3, '12:00')).toMatchObject({
      status: 'closed',
      opensAt: '18:00',
    });
  });

  it('overnight across the week end: Saturday 22:00 to Sunday 03:00', () => {
    const club = [period(SAT, '22:00', SUN, '03:00')];
    expect(checkOpeningHours(club, SAT, '23:00')).toMatchObject({
      status: 'open',
      closesAt: '03:00',
    });
    expect(checkOpeningHours(club, SUN, '01:00')).toMatchObject({
      status: 'open',
      closesAt: '03:00',
    });
    expect(checkOpeningHours(club, SUN, '02:30').status).toBe('closes_soon');
    expect(checkOpeningHours(club, SUN, '04:00').status).toBe('closed');
    expect(checkOpeningHours(club, FRI, '23:00').status).toBe('closed');
  });

  it('open around the clock (open day 0 00:00, no close)', () => {
    const always = [{ open: { day: 0, hour: 0, minute: 0 } }];
    for (const [day, time] of [
      [SUN, '00:00'],
      [TUE, '03:00'],
      [SAT, '23:59'],
    ] as const) {
      expect(checkOpeningHours(always, day, time)).toEqual({
        status: 'open',
        hoursThatDay: [ALL_DAY_TEXT],
        allDay: true,
      });
    }
  });

  it('24 hours written as back-to-back daily periods is open (not closing soon at midnight)', () => {
    const daily = [0, 1, 2, 3, 4, 5, 6].map((d) => period(d, '00:00', (d + 1) % 7, '00:00'));
    expect(checkOpeningHours(daily, TUE, '23:30')).toMatchObject({ status: 'open', allDay: true });
  });

  it('a 24-hour day followed by a closed day closes at midnight', () => {
    const fridayOnly = [period(FRI, '00:00', SAT, '00:00')];
    expect(checkOpeningHours(fridayOnly, FRI, '12:00')).toEqual({
      status: 'open',
      hoursThatDay: [ALL_DAY_TEXT],
      closesAt: '00:00',
    });
    expect(checkOpeningHours(fridayOnly, FRI, '23:30').status).toBe('closes_soon');
    expect(checkOpeningHours(fridayOnly, SAT, '00:30').status).toBe('closed');
  });

  it('several periods a day: open, closed in the break with the next opening, open again', () => {
    const split = [...everyDay('12:00', '15:00'), ...everyDay('19:00', '23:00')];
    expect(checkOpeningHours(split, TUE, '13:00')).toMatchObject({
      status: 'open',
      closesAt: '15:00',
    });
    expect(checkOpeningHours(split, TUE, '16:00')).toEqual({
      status: 'closed',
      hoursThatDay: ['12:00–15:00', '19:00–23:00'],
      opensAt: '19:00',
    });
    expect(checkOpeningHours(split, TUE, '22:30')).toMatchObject({
      status: 'closes_soon',
      closesAt: '23:00',
    });
    expect(checkOpeningHours(split, TUE, '23:30')).toEqual({
      status: 'closed',
      hoursThatDay: ['12:00–15:00', '19:00–23:00'],
    });
  });

  it('missing or unreadable hours give unknown, never a guess', () => {
    expect(checkOpeningHours(undefined, TUE, '10:00')).toEqual({
      status: 'unknown',
      hoursThatDay: [],
    });
    expect(checkOpeningHours([], TUE, '10:00').status).toBe('unknown');
    // A period without a close that is not the 24-hour marker.
    expect(checkOpeningHours([{ open: { day: 2, hour: 9, minute: 0 } }], TUE, '10:00').status).toBe(
      'unknown',
    );
    // Out-of-range values are ignored.
    expect(
      checkOpeningHours(
        [{ open: { day: 9, hour: 9, minute: 0 }, close: { day: 9, hour: 18, minute: 0 } }],
        TUE,
        '10:00',
      ).status,
    ).toBe('unknown');
  });

  it('a bad time or weekday is unknown', () => {
    expect(checkOpeningHours(museum, TUE, '24:00').status).toBe('unknown');
    expect(checkOpeningHours(museum, TUE, '9:00').status).toBe('unknown');
    expect(checkOpeningHours(museum, 7, '10:00').status).toBe('unknown');
  });

  it('accepts a close hour of 24 (end of day)', () => {
    const late = [period(TUE, '20:00', TUE, '24:00')];
    expect(checkOpeningHours(late, TUE, '22:00')).toMatchObject({
      status: 'open',
      closesAt: '00:00',
    });
  });
});

describe('opening-hours helpers', () => {
  it('parseTime reads HH:mm only', () => {
    expect(parseTime('00:00')).toBe(0);
    expect(parseTime('23:59')).toBe(23 * 60 + 59);
    for (const bad of ['24:00', '7:30', '12:60', '12-30', '']) expect(parseTime(bad)).toBeNull();
  });

  it('weekdayOf gives 0 for Sunday', () => {
    expect(weekdayOf('2026-12-13')).toBe(SUN);
    expect(weekdayOf('2026-12-10')).toBe(4);
  });
});
