/**
 * Calendar logic for the bot. Dates are "YYYY-MM-DD" strings. Trip dates are stored as
 * midnight UTC, so their UTC date parts are the dates the user picked.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

export type TripDates = { startDate: Date | string; endDate: Date | string };

/** Today's date ("YYYY-MM-DD") on the wall clock of `timeZone` at the moment `now`. */
export function dateInZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
}

function isoOf(dayNum: number): string {
  return new Date(dayNum * DAY_MS).toISOString().slice(0, 10);
}

/** The date `days` later (or earlier, when negative). */
export function addDays(iso: string, days: number): string {
  return isoOf(dayNumber(iso) + days);
}

/** A stored trip date as "YYYY-MM-DD" (its UTC date parts). */
export function tripDateIso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString().slice(0, 10);
}

/** The 0-based trip day of `iso`, or null when the date is outside the trip. */
export function tripDayIndex(trip: TripDates, iso: string): number | null {
  const index = dayNumber(iso) - dayNumber(tripDateIso(trip.startDate));
  const last = dayNumber(tripDateIso(trip.endDate)) - dayNumber(tripDateIso(trip.startDate));
  return Number.isFinite(index) && index >= 0 && index <= last ? index : null;
}

/** The date of trip day `index`. */
export function tripDayDate(trip: TripDates, index: number): string {
  return addDays(tripDateIso(trip.startDate), index);
}

/** "10.12" (day.month, no leading zeros, like the website). */
export function shortDate(iso: string): string {
  const [, month, day] = iso.split('-').map(Number);
  return `${day}.${month}`;
}

/** "יום חמישי 10.12" */
export function dayTitle(iso: string): string {
  const weekday = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return `יום ${WEEKDAYS[weekday]} ${shortDate(iso)}`;
}

/**
 * The trip the bot talks about: the one that includes `today` (the latest to start, when
 * trips overlap); else the next to start; else the one that ended last; null without trips.
 */
export function pickActiveTrip<T extends TripDates>(trips: readonly T[], today: string): T | null {
  const now = dayNumber(today);
  const span = (trip: T) => ({
    trip,
    start: dayNumber(tripDateIso(trip.startDate)),
    end: dayNumber(tripDateIso(trip.endDate)),
  });
  const all = trips.map(span);

  const current = all
    .filter((t) => t.start <= now && now <= t.end)
    .sort((a, b) => b.start - a.start || a.end - b.end)[0];
  if (current) return current.trip;

  const next = all.filter((t) => t.start > now).sort((a, b) => a.start - b.start)[0];
  if (next) return next.trip;

  const past = all.filter((t) => t.end < now).sort((a, b) => b.end - a.end)[0];
  return past?.trip ?? null;
}
