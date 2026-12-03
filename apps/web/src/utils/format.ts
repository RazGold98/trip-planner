/** Distance for people: "350 מ'" under 1 km, "1.2 ק"מ" from 1 km (one decimal, none for whole km). */
export function formatDistance(meters: number): string {
  const rounded = Math.round(meters);
  if (rounded < 1000) {
    return `${rounded} מ'`;
  }
  // Round to one decimal first, then drop a trailing ".0": 10000 -> "10", 1000 -> "1".
  const km = Number((meters / 1000).toFixed(1));
  return `${km} ק"מ`;
}

// Trip dates are stored as midnight UTC, so format them in UTC to keep the calendar day.
const tripDateFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** A trip date (ISO string) in Hebrew, e.g. "1 בדצמ׳ 2026". Falls back to the raw string. */
export function formatTripDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : tripDateFormat.format(date);
}

const ratingFormat = new Intl.NumberFormat('he-IL', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const countFormat = new Intl.NumberFormat('he-IL');

/** A Google rating with one decimal, e.g. "4.6". */
export function formatRating(rating: number): string {
  return ratingFormat.format(rating);
}

/** A rating count with thousands separators, e.g. "1,284". */
export function formatRatingCount(count: number): string {
  return countFormat.format(count);
}
