import { tripDateIso, type TripDates } from './telegram-dates';

/**
 * Which trip the bot talks about. Pure functions: the trips are the user's own (already
 * filtered by owner), and the remembered selection is only a pointer checked against them.
 */

/** At most this many trips in the "על איזה טיול מדובר?" buttons. */
export const MAX_TRIP_OPTIONS = 8;

export type ChatTrip = TripDates & {
  _id: unknown;
  destinationCity: string;
  destinationCountry: string;
};

export type TripSelection<T> =
  { kind: 'none' } | { kind: 'selected'; trip: T } | { kind: 'choose'; options: T[] };

const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);

/**
 * The trips in the order to offer them: the ones that include `today` (latest start first),
 * then upcoming ones by start date, then past ones, most recent first.
 */
export function orderTrips<T extends ChatTrip>(trips: readonly T[], today: string): T[] {
  const now = dayNumber(today);
  const spans = trips.map((trip) => ({
    trip,
    start: dayNumber(tripDateIso(trip.startDate)),
    end: dayNumber(tripDateIso(trip.endDate)),
  }));
  const current = spans
    .filter((t) => t.start <= now && now <= t.end)
    .sort((a, b) => b.start - a.start || a.end - b.end);
  const upcoming = spans.filter((t) => t.start > now).sort((a, b) => a.start - b.start);
  const past = spans.filter((t) => t.end < now).sort((a, b) => b.end - a.end);
  return [...current, ...upcoming, ...past].map((t) => t.trip);
}

/**
 * none: no trips. selected: the remembered trip (when it is still one of the user's), or
 * the only trip. choose: several trips and no valid selection (at most 8 options, ordered).
 */
export function selectTripForChat<T extends ChatTrip>(
  trips: readonly T[],
  selectedTripId: string | null | undefined,
  today: string,
): TripSelection<T> {
  if (trips.length === 0) return { kind: 'none' };
  const selected = selectedTripId
    ? trips.find((trip) => String(trip._id) === selectedTripId)
    : undefined;
  if (selected) return { kind: 'selected', trip: selected };
  if (trips.length === 1) return { kind: 'selected', trip: trips[0] };
  return { kind: 'choose', options: orderTrips(trips, today).slice(0, MAX_TRIP_OPTIONS) };
}

/** True when the trips touch more than one calendar year (labels then show the year). */
export function tripsSpanYears(trips: readonly TripDates[]): boolean {
  const years = new Set(
    trips
      .flatMap((trip) => [tripDateIso(trip.startDate), tripDateIso(trip.endDate)])
      .map((iso) => iso.slice(0, 4)),
  );
  return years.size > 1;
}

/** "10–12.12", "28.11–2.12", "10.12"; with the year: "10–12.12.2026", "28.12.2026–2.1.2027". */
export function dateRange(trip: TripDates, withYear: boolean): string {
  const [sy, sm, sd] = tripDateIso(trip.startDate).split('-').map(Number);
  const [ey, em, ed] = tripDateIso(trip.endDate).split('-').map(Number);
  const year = (y: number) => (withYear ? `.${y}` : '');
  if (sy === ey && sm === em) {
    return sd === ed ? `${sd}.${sm}${year(sy)}` : `${sd}–${ed}.${sm}${year(sy)}`;
  }
  if (sy === ey) return `${sd}.${sm}–${ed}.${em}${year(sy)}`;
  return `${sd}.${sm}${year(sy)}–${ed}.${em}${year(ey)}`;
}

/** "תל אביב, ישראל · 10–12.12" (plain text: escape it for HTML messages). */
export function tripLabel(trip: ChatTrip, withYear: boolean): string {
  const place = [trip.destinationCity, trip.destinationCountry]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
  return `${place} · ${dateRange(trip, withYear)}`;
}

/** "t:<tripId>" (a trip choice button). */
export function tripCallbackData(tripId: string): string {
  return `t:${tripId}`;
}

export function parseTripCallback(data: string): string | null {
  const match = /^t:([a-f0-9]{24})$/.exec(data);
  return match ? match[1] : null;
}
