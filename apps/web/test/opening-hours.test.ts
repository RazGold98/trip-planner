import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALL_DAY_TEXT,
  checkHours,
  type HoursPeriod,
  isClosedAtItem,
  scheduledHoursNote,
  weekdayOfIso,
} from '../src/utils/opening-hours.ts';

const SUNDAY = '2026-12-06';
const MONDAY = '2026-12-07';
const SATURDAY = '2026-12-12';

const at = (day: number, hour: number, minute = 0) => ({ day, hour, minute });
/** Every day 09:00–17:00 except Monday (day 1). */
const weekdays: HoursPeriod[] = [0, 2, 3, 4, 5, 6].map((day) => ({
  open: at(day, 9),
  close: at(day, 17),
}));
/** A bar: every night 20:00 to 02:00 the next day (Saturday into Sunday too). */
const bar: HoursPeriod[] = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
  open: at(day, 20),
  close: at((day + 1) % 7, 2),
}));
const allDay: HoursPeriod[] = [{ open: at(0, 0) }];

describe('opening hours: weekday', () => {
  it('Google counts 0 = Sunday; trip dates use the UTC day', () => {
    assert.equal(weekdayOfIso(SUNDAY), 0);
    assert.equal(weekdayOfIso(MONDAY), 1);
    assert.equal(weekdayOfIso(SATURDAY), 6);
    assert.equal(weekdayOfIso('not a date'), null);
  });

  it('the item on Sunday is checked against Sunday (day 0), not Monday', () => {
    // Closed only on Monday: open on Sunday at 10:00, closed on Monday at 10:00.
    assert.equal(scheduledHoursNote(weekdays, SUNDAY, '10:00')?.kind, 'open');
    assert.equal(scheduledHoursNote(weekdays, MONDAY, '10:00')?.kind, 'closed');
  });
});

describe('opening hours: the check', () => {
  it('open inside the hours, closed before and after', () => {
    assert.equal(checkHours(weekdays, 0, '09:00').status, 'open');
    assert.equal(checkHours(weekdays, 0, '16:59').status, 'open');
    assert.equal(checkHours(weekdays, 0, '08:59').status, 'closed');
    assert.equal(checkHours(weekdays, 0, '18:00').status, 'closed');
  });

  it('a time exactly at closing counts as closed', () => {
    assert.equal(checkHours(weekdays, 0, '17:00').status, 'closed');
    assert.equal(checkHours(bar, 2, '02:00').status, 'closed');
  });

  it('overnight: open after midnight from the night before', () => {
    // Tuesday 01:00 belongs to Monday's 20:00–02:00.
    const night = checkHours(bar, 2, '01:00');
    assert.equal(night.status, 'open');
    assert.equal(night.closesAt, '02:00');
    // Sunday 01:00 belongs to Saturday's period (wraps the week).
    assert.equal(checkHours(bar, 0, '01:00').status, 'open');
    assert.equal(checkHours(bar, 0, '12:00').status, 'closed');
    assert.deepEqual(checkHours(bar, 3, '12:00').hoursThatDay, ['20:00–02:00']);
  });

  it('open 24 hours', () => {
    const check = checkHours(allDay, 3, '04:00');
    assert.equal(check.status, 'open');
    assert.equal(check.allDay, true);
    assert.deepEqual(check.hoursThatDay, [ALL_DAY_TEXT]);
    // Back-to-back 00:00–24:00 periods every day are also around the clock.
    const chained = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
      open: at(day, 0),
      close: at((day + 1) % 7, 0),
    }));
    assert.equal(checkHours(chained, 5, '23:30').allDay, true);
  });

  it('no hours, or unreadable ones: unknown (never a guess)', () => {
    assert.equal(checkHours(undefined, 1, '10:00').status, 'unknown');
    assert.equal(checkHours([], 1, '10:00').status, 'unknown');
    assert.equal(checkHours([{ open: at(9, 9), close: at(9, 10) }], 1, '10:00').status, 'unknown');
    assert.equal(checkHours(weekdays, 1, '25:00').status, 'unknown');
    assert.equal(checkHours(weekdays, 7, '10:00').status, 'unknown');
  });
});

describe('opening hours: the place window line', () => {
  it('closed at that time, with that day hours', () => {
    assert.deepEqual(scheduledHoursNote(weekdays, SUNDAY, '20:00'), {
      kind: 'closed',
      text: 'סגור בשעה הזו ביום ראשון',
      hoursLabel: 'שעות הפתיחה ביום ראשון:',
      hours: '09:00–17:00',
    });
  });

  it('a day with no hours listed: closed that day', () => {
    assert.deepEqual(scheduledHoursNote(weekdays, MONDAY, '12:00'), {
      kind: 'closed',
      text: 'סגור ביום שני',
      hoursLabel: null,
      hours: null,
    });
  });

  it('open: a calm line with the closing time', () => {
    assert.deepEqual(scheduledHoursNote(weekdays, SATURDAY, '15:30'), {
      kind: 'open',
      text: 'פתוח בשעה הזו (עד 17:00)',
    });
    assert.deepEqual(scheduledHoursNote(allDay, SATURDAY, '03:00'), {
      kind: 'open',
      text: `פתוח בשעה הזו (${ALL_DAY_TEXT})`,
    });
    // Saturday 23:00 at the bar: open until 02:00 on Sunday.
    assert.equal(scheduledHoursNote(bar, SATURDAY, '23:00')?.text, 'פתוח בשעה הזו (עד 02:00)');
  });

  it('nothing new without hours, without a time or without a day', () => {
    assert.equal(scheduledHoursNote(undefined, SUNDAY, '10:00'), null);
    assert.equal(scheduledHoursNote([], SUNDAY, '10:00'), null);
    assert.equal(scheduledHoursNote(weekdays, SUNDAY, undefined), null);
    assert.equal(scheduledHoursNote(weekdays, SUNDAY, ''), null);
    assert.equal(scheduledHoursNote(weekdays, undefined, '10:00'), null);
  });

  it('the schedule row marker: only for known hours that say closed', () => {
    assert.equal(isClosedAtItem(weekdays, MONDAY, '10:00'), true);
    assert.equal(isClosedAtItem(weekdays, SUNDAY, '17:00'), true);
    assert.equal(isClosedAtItem(weekdays, SUNDAY, '10:00'), false);
    assert.equal(isClosedAtItem(undefined, MONDAY, '10:00'), false);
    assert.equal(isClosedAtItem(weekdays, MONDAY, undefined), false);
  });
});
