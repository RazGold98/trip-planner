export type TripDay = {
  index: number;
  /** YYYY-MM-DD */
  iso: string;
  /** "יום ה׳ 10.12" */
  label: string;
  /** "ה׳ 10.12" (the compact tab's second line) */
  date: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

/** The calendar date of a trip date (stored as midnight UTC) as a UTC day number. */
function utcDay(value: string): number {
  const date = new Date(value);
  return Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS,
  );
}

/** "יום ה׳ 10.12" for a UTC day number. */
export function dayLabel(dayNumber: number): string {
  const date = new Date(dayNumber * DAY_MS);
  return `יום ${WEEKDAY_LETTERS[date.getUTCDay()]} ${date.getUTCDate()}.${date.getUTCMonth() + 1}`;
}

/**
 * Every day of the trip, start to end inclusive, from the UTC date parts (so no time
 * zone moves a day). Empty for an invalid or reversed range.
 */
export function tripDays(start: string, end: string): TripDay[] {
  const from = utcDay(start);
  const to = utcDay(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return [];
  return Array.from({ length: to - from + 1 }, (_, index) => {
    const day = from + index;
    return {
      index,
      iso: new Date(day * DAY_MS).toISOString().slice(0, 10),
      label: dayLabel(day),
      date: dayLabel(day).replace(/^יום /, ''),
    };
  });
}
