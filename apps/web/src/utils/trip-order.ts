/**
 * "הטיולים שלי": which trips are now, coming or over, their order, and the countdown.
 * Trip dates are midnight UTC (calendar days), compared with today's local calendar day.
 */

type TripDates = { startDate: string; endDate: string };

export type TripTiming = 'current' | 'upcoming' | 'past';

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" of a trip date (its UTC calendar day). */
function dayOf(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

/** Today's local calendar day as "YYYY-MM-DD". */
export function localToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function tripTiming(trip: TripDates, today: string): TripTiming {
  if (dayOf(trip.endDate) < today) return 'past';
  if (dayOf(trip.startDate) > today) return 'upcoming';
  return 'current';
}

/** Whole days from today to the trip's first day (0 or less once it started). */
export function daysUntil(trip: TripDates, today: string): number {
  return Math.round((Date.parse(dayOf(trip.startDate)) - Date.parse(today)) / DAY_MS);
}

/** How many days the trip has (start and end included). */
export function tripLength(trip: TripDates): number {
  return (
    Math.round((Date.parse(dayOf(trip.endDate)) - Date.parse(dayOf(trip.startDate))) / DAY_MS) + 1
  );
}

/** "7 ימים" / "יום אחד" / "יומיים" */
export function tripLengthText(days: number): string {
  if (days === 1) return 'יום אחד';
  if (days === 2) return 'יומיים';
  return `${days} ימים`;
}

/**
 * The trips in display order: the current trip(s), then the coming ones (soonest first),
 * then the past ones (most recent first). Ties keep the server's order.
 */
export function orderTrips<T extends TripDates>(trips: readonly T[], today: string): T[] {
  const rank: Record<TripTiming, number> = { current: 0, upcoming: 1, past: 2 };
  return trips
    .map((trip, index) => ({ trip, index, timing: tripTiming(trip, today) }))
    .sort((a, b) => {
      if (a.timing !== b.timing) return rank[a.timing] - rank[b.timing];
      const byStart = a.trip.startDate.localeCompare(b.trip.startDate);
      const ordered = a.timing === 'past' ? -byStart : byStart;
      return ordered || a.index - b.index;
    })
    .map((entry) => entry.trip);
}

/** The featured (wide) card: the first trip that is not over, or none. */
export function featuredTrip<T extends TripDates>(ordered: readonly T[], today: string): T | null {
  return ordered.find((trip) => tripTiming(trip, today) !== 'past') ?? null;
}

/** The badge: "עכשיו" during the trip, "מחר", "בעוד יומיים", "בעוד 14 יום"; none when over. */
export function countdownText(trip: TripDates, today: string): string | null {
  const timing = tripTiming(trip, today);
  if (timing === 'past') return null;
  if (timing === 'current') return 'עכשיו';
  const days = daysUntil(trip, today);
  if (days === 1) return 'מחר';
  if (days === 2) return 'בעוד יומיים';
  return `בעוד ${days} יום`;
}
