/**
 * Is a scheduled place open at its day and time? Pure code, modeled on the server's
 * telegram-agent/opening-hours.ts, from Google's REGULAR opening hours (`periods`) that
 * the place window already loaded. Special days and holidays are not known.
 *
 * Google's periods: `open` and `close` each have day (0 = Sunday ... 6 = Saturday), hour
 * and minute. A period may end on a later day (open past midnight, also Saturday into
 * Sunday). A place open around the clock has one period that opens on day 0 at 00:00 and
 * has no `close`. A time exactly at closing counts as closed.
 */

export type HoursPoint = { day: number; hour: number; minute: number };
export type HoursPeriod = { open: HoursPoint; close?: HoursPoint };

export type HoursCheck = {
  status: 'open' | 'closed' | 'unknown';
  /** That weekday's opening hours, e.g. ["09:00–13:00", "16:00–20:00"] or ["24 שעות"]. */
  hoursThatDay: string[];
  /** When open: the closing time ("02:00" for a place that closes after midnight). */
  closesAt?: string;
  allDay?: boolean;
};

const DAY = 24 * 60;
const WEEK = 7 * DAY;
export const ALL_DAY_TEXT = '24 שעות';
/** Hebrew weekday names, 0 = Sunday (as Google and getUTCDay count). */
export const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

type Interval = { start: number; end: number };

/** "HH:mm" → minutes after midnight, or null. */
export function parseTime(time: string | null | undefined): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time ?? '');
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** 0 = Sunday for a trip date "YYYY-MM-DD" (trip dates are midnight UTC: the UTC day). */
export function weekdayOfIso(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay();
  return Number.isInteger(day) ? day : null;
}

function format(minutes: number): string {
  const inDay = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(inDay / 60)).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`;
}

function isValidPoint(point: HoursPoint | undefined): point is HoursPoint {
  return (
    !!point &&
    Number.isInteger(point.day) &&
    point.day >= 0 &&
    point.day <= 6 &&
    Number.isInteger(point.hour) &&
    point.hour >= 0 &&
    point.hour <= 24 &&
    Number.isInteger(point.minute) &&
    point.minute >= 0 &&
    point.minute <= 59
  );
}

const pointMinutes = (point: HoursPoint) => point.day * DAY + point.hour * 60 + point.minute;

/** Week-minute intervals, start in [0, WEEK); an end past the week wraps into Sunday. */
function intervals(periods: readonly HoursPeriod[]): Interval[] {
  return periods.flatMap((period) => {
    if (!isValidPoint(period.open) || !isValidPoint(period.close)) return [];
    const start = pointMinutes(period.open) % WEEK;
    let end = pointMinutes(period.close);
    // Closes on an earlier weekday (Saturday night into Sunday), or a same-time close.
    while (end <= start) end += WEEK;
    return [{ start, end }];
  });
}

/** The interval holding minute `t`, as minutes from t's week start (also one from last week). */
function containing(list: readonly Interval[], t: number): Interval | undefined {
  for (const interval of list) {
    if (t >= interval.start && t < interval.end) return interval;
    if (t + WEEK >= interval.start && t + WEEK < interval.end) {
      return { start: interval.start - WEEK, end: interval.end - WEEK };
    }
  }
  return undefined;
}

/** Follows back-to-back periods (e.g. 00:00–24:00 every day) to the real closing time. */
function realEnd(list: readonly Interval[], end: number, from: number): number {
  let current = end;
  for (let steps = 0; steps < 14 && current - from < WEEK; steps += 1) {
    const next = list.find((i) => i.start === ((current % WEEK) + WEEK) % WEEK);
    if (!next) break;
    current += next.end - next.start;
  }
  return current;
}

/** Status at `weekday` (0 = Sunday) and `time` ("HH:mm"). Missing hours: 'unknown'. */
export function checkHours(
  periods: readonly HoursPeriod[] | undefined,
  weekday: number,
  time: string,
): HoursCheck {
  const minutes = parseTime(time);
  if (
    !periods?.length ||
    minutes === null ||
    !Number.isInteger(weekday) ||
    weekday < 0 ||
    weekday > 6
  ) {
    return { status: 'unknown', hoursThatDay: [] };
  }
  const alwaysOpen = periods.some(
    (p) => isValidPoint(p.open) && !p.close && p.open.hour === 0 && p.open.minute === 0,
  );
  if (alwaysOpen) return { status: 'open', hoursThatDay: [ALL_DAY_TEXT], allDay: true };
  const list = intervals(periods);
  if (list.length === 0) return { status: 'unknown', hoursThatDay: [] };

  const dayStart = weekday * DAY;
  const hoursThatDay = list
    .filter((i) => i.start >= dayStart && i.start < dayStart + DAY)
    .sort((a, b) => a.start - b.start)
    .map((i) => (i.end - i.start >= DAY ? ALL_DAY_TEXT : `${format(i.start)}–${format(i.end)}`));

  const t = dayStart + minutes;
  const current = containing(list, t);
  if (!current) return { status: 'closed', hoursThatDay };
  const end = realEnd(list, current.end, t);
  if (end - t >= WEEK) return { status: 'open', hoursThatDay: [ALL_DAY_TEXT], allDay: true };
  return { status: 'open', hoursThatDay, closesAt: format(end) };
}

export type ScheduledHoursNote =
  /** hours: that day's ranges ("09:00–13:00, 16:00–20:00"), shown left to right. */
  | { kind: 'closed'; text: string; hoursLabel: string | null; hours: string | null }
  | { kind: 'open'; text: string };

/**
 * The place window's line for a scheduled item: its trip day ("YYYY-MM-DD") and time.
 * null when there is nothing to say (no time, no hours, unreadable hours).
 */
export function scheduledHoursNote(
  periods: readonly HoursPeriod[] | undefined,
  isoDate: string | undefined,
  time: string | null | undefined,
): ScheduledHoursNote | null {
  const weekday = isoDate ? weekdayOfIso(isoDate) : null;
  if (weekday === null || parseTime(time) === null) return null;
  const check = checkHours(periods, weekday, time as string);
  const dayName = WEEKDAY_NAMES[weekday];
  if (check.status === 'unknown') return null;
  if (check.status === 'open') {
    const until = check.allDay
      ? ` (${ALL_DAY_TEXT})`
      : check.closesAt
        ? ` (עד ${check.closesAt})`
        : '';
    return { kind: 'open', text: `פתוח בשעה הזו${until}` };
  }
  if (check.hoursThatDay.length === 0) {
    return { kind: 'closed', text: `סגור ביום ${dayName}`, hoursLabel: null, hours: null };
  }
  return {
    kind: 'closed',
    text: `סגור בשעה הזו ביום ${dayName}`,
    hoursLabel: `שעות הפתיחה ביום ${dayName}:`,
    hours: check.hoursThatDay.join(', '),
  };
}

/** The schedule row's marker: only when the hours are known and say closed. */
export function isClosedAtItem(
  periods: readonly HoursPeriod[] | undefined,
  isoDate: string | undefined,
  time: string | null | undefined,
): boolean {
  return scheduledHoursNote(periods, isoDate, time)?.kind === 'closed';
}
