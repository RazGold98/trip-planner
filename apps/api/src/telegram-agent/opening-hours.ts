import type { HoursPeriod, HoursPoint } from '../places/place-details.service';

/**
 * Is a place open at a given weekday and time? Deterministic code (never the model),
 * from Google's REGULAR opening hours (`regularOpeningHours.periods`): special days and
 * holidays are not known. Times are the place's local time.
 *
 * Google's periods: `open` and `close` each have day (0 = Sunday ... 6 = Saturday),
 * hour and minute. A period may end on a later day (open past midnight, also Saturday
 * into Sunday). A place open around the clock has one period that opens on day 0 at
 * 00:00 and has no `close`.
 */

export type OpeningStatus = 'open' | 'closed' | 'closes_soon' | 'unknown';

/** "closes_soon": open now and closing within this many minutes. */
export const CLOSES_SOON_MINUTES = 60;

export type OpeningCheck = {
  status: OpeningStatus;
  /** That weekday's opening hours, e.g. ["09:00–13:00", "16:00–20:00"] or ["24 שעות"]. */
  hoursThatDay: string[];
  /** When open: the closing time ("02:00" for a place that closes after midnight). */
  closesAt?: string;
  /** When closed: the next opening later that same day, if any. */
  opensAt?: string;
  /** Open around the clock. */
  allDay?: boolean;
};

const DAY = 24 * 60;
const WEEK = 7 * DAY;
export const ALL_DAY_TEXT = '24 שעות';

type Interval = { start: number; end: number };

/** "HH:mm" → minutes after midnight, or null. */
export function parseTime(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

function format(minutes: number): string {
  const inDay = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(inDay / 60)).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`;
}

const pointMinutes = (point: HoursPoint) => point.day * DAY + point.hour * 60 + point.minute;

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

/** A place that is always open: an open at 00:00 with no close. */
function isAlwaysOpen(periods: readonly HoursPeriod[]): boolean {
  return periods.some(
    (p) => isValidPoint(p.open) && !p.close && p.open.hour === 0 && p.open.minute === 0,
  );
}

/** Week-minute intervals, start in [0, WEEK); an end past the week wraps into Sunday. */
function intervals(periods: readonly HoursPeriod[]): Interval[] {
  return periods.flatMap((period) => {
    if (!isValidPoint(period.open) || !isValidPoint(period.close)) return [];
    const start = pointMinutes(period.open) % WEEK;
    let end = pointMinutes(period.close);
    // Closes on an earlier weekday (Saturday night into Sunday) or a same-time close
    // (24 hours): it ends the following week.
    while (end <= start) end += WEEK;
    return [{ start, end }];
  });
}

/** The interval holding minute `t` (0..WEEK), as absolute minutes from t's week start. */
function containing(list: readonly Interval[], t: number): Interval | undefined {
  for (const interval of list) {
    if (t >= interval.start && t < interval.end) return interval;
    // An interval that started late last week and runs into this one.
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

/**
 * The status at `weekday` (0 = Sunday) and `time` ("HH:mm"). Missing or unreadable hours
 * give 'unknown', never a guess.
 */
export function checkOpeningHours(
  periods: readonly HoursPeriod[] | undefined,
  weekday: number,
  time: string,
): OpeningCheck {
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
  if (isAlwaysOpen(periods)) {
    return { status: 'open', hoursThatDay: [ALL_DAY_TEXT], allDay: true };
  }
  const list = intervals(periods);
  if (list.length === 0) return { status: 'unknown', hoursThatDay: [] };

  const dayStart = weekday * DAY;
  const hoursThatDay = list
    .filter((i) => i.start >= dayStart && i.start < dayStart + DAY)
    .sort((a, b) => a.start - b.start)
    .map((i) => (i.end - i.start >= DAY ? ALL_DAY_TEXT : `${format(i.start)}–${format(i.end)}`));

  const t = dayStart + minutes;
  const current = containing(list, t);
  if (current) {
    const end = realEnd(list, current.end, t);
    if (end - t >= WEEK) return { status: 'open', hoursThatDay: [ALL_DAY_TEXT], allDay: true };
    return {
      status: end - t <= CLOSES_SOON_MINUTES ? 'closes_soon' : 'open',
      hoursThatDay,
      closesAt: format(end),
    };
  }
  const later = list
    .filter((i) => i.start > t && i.start < dayStart + DAY)
    .sort((a, b) => a.start - b.start)[0];
  return { status: 'closed', hoursThatDay, ...(later ? { opensAt: format(later.start) } : {}) };
}

/** 0 = Sunday, for a "YYYY-MM-DD" date. */
export function weekdayOf(isoDate: string): number {
  return new Date(`${isoDate}T00:00:00Z`).getUTCDay();
}
