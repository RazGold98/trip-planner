/**
 * Pure helpers for the place details window (tested with the Node test runner).
 */

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/** 0 = Sunday on the wall clock of an IANA zone; null for a zone this browser does not know. */
function weekdayInZone(nowMs: number, timeZone: string): number | null {
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(nowMs);
    return WEEKDAY_INDEX[name] ?? null;
  } catch {
    return null;
  }
}

/**
 * Which row of Google's weekly hours is "today" at the place: Google lists the week
 * from Monday (row 0) to Sunday (row 6). The place's own UTC offset decides the date,
 * so a place in Tokyo is already on Tuesday while the browser in Israel is on Monday.
 * Without an offset, the trip's zone (when known), else the browser's own day.
 */
export function todayRowIndex(nowMs: number, utcOffsetMinutes?: number, timeZone?: string): number {
  const day =
    typeof utcOffsetMinutes === 'number' && Number.isFinite(utcOffsetMinutes)
      ? new Date(nowMs + utcOffsetMinutes * 60_000).getUTCDay()
      : ((timeZone ? weekdayInZone(nowMs, timeZone) : null) ?? new Date(nowMs).getDay());
  // getUTCDay: 0 = Sunday; Monday-first rows: Monday = 0 ... Sunday = 6.
  return (day + 6) % 7;
}

/** Index i in a gallery of n photos, wrapping around at both ends. */
export function wrapIndex(i: number, n: number): number {
  if (!Number.isInteger(n) || n <= 0 || !Number.isFinite(i)) return 0;
  return ((Math.trunc(i) % n) + n) % n;
}

export type DetailsData = {
  summary?: string;
  weekdayDescriptions?: string[];
  rating?: number;
  ratingCount?: number;
  websiteUri?: string;
  phone?: string;
  googleMapsUri?: string;
  photos?: unknown[];
};

/** Which sections of the window have something to show (never an empty "אין" block). */
export function detailsSections(details: DetailsData | undefined) {
  return {
    photos: (details?.photos?.length ?? 0) > 0,
    summary: Boolean(details?.summary?.trim()),
    rating: typeof details?.rating === 'number' && Number.isFinite(details.rating),
    hours: (details?.weekdayDescriptions?.length ?? 0) > 0,
    website: Boolean(details?.websiteUri),
    phone: Boolean(details?.phone),
  };
}

const COUNT_FORMAT = new Intl.NumberFormat('he-IL');

/** "4.6 (1,284 דירוגים)", "4.0 (דירוג אחד)" or just "4.6" without a count. */
export function ratingLine(rating: number, count?: number): string {
  const value = rating.toFixed(1);
  if (typeof count !== 'number' || !Number.isInteger(count) || count <= 0) return value;
  if (count === 1) return `${value} (דירוג אחד)`;
  return `${value} (${COUNT_FORMAT.format(count)} דירוגים)`;
}
