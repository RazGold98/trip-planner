const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar date (UTC parts) as a day number, so no time zone changes the count. */
function utcDayNumber(value: Date | string): number {
  const date = value instanceof Date ? value : new Date(value);
  return Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / DAY_MS,
  );
}

/**
 * Number of trip days: every calendar day from the start date to the end date,
 * inclusive (a same-day trip has 1). Trip dates are stored as midnight UTC, so the
 * UTC date parts are the dates the user picked. 0 for an invalid or reversed range.
 */
export function tripDayCount(start: Date | string, end: Date | string): number {
  const from = utcDayNumber(start);
  const to = utcDayNumber(end);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) return 0;
  return to - from + 1;
}
