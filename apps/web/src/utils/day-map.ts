/**
 * The day map's pure logic (no React, no Google): which schedule items get a marker,
 * their numbers, the area to show, and whether the card is shown at all.
 */
import { dayItems, entryKey, type ScheduleEntry } from './schedule.ts';

export type LatLng = { lat: number; lng: number };

/** One numbered place on the map. `key` is the schedule entry key ("place:<id>"). */
export type DayMarker = LatLng & {
  key: string;
  placeId: string;
  /** 1, 2, 3... in the day's order. */
  number: number;
  name: string;
};

type MapPlace = { name: string; lat: number; lng: number };

export function isLatLng(point: Partial<LatLng> | null | undefined): point is LatLng {
  return (
    !!point &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat as number) <= 90 &&
    Math.abs(point.lng as number) <= 180
  );
}

/**
 * The day's places in the schedule's order (the timeline the panel shows), numbered
 * 1..n. Blocks (arrival, rest, nap, free time) and places without a position (not
 * loaded yet, or gone) are skipped and take no number.
 */
export function dayMarkers(
  items: readonly ScheduleEntry[],
  dayIndex: number,
  places: ReadonlyMap<string, MapPlace>,
): DayMarker[] {
  const markers: DayMarker[] = [];
  for (const item of dayItems(items, dayIndex)) {
    if (item.kind !== 'place') continue;
    const place = places.get(item.placeId);
    if (!place || !isLatLng(place)) continue;
    markers.push({
      key: entryKey(item),
      placeId: item.placeId,
      number: markers.length + 1,
      name: place.name,
      lat: place.lat,
      lng: place.lng,
    });
  }
  return markers;
}

/**
 * The number each located place carries on the day map, by entry key: the timeline shows
 * the same number next to the stop. Blocks and places without a position have none.
 */
export function dayNumbers(
  items: readonly ScheduleEntry[],
  dayIndex: number,
  places: ReadonlyMap<string, MapPlace>,
): Map<string, number> {
  return new Map(dayMarkers(items, dayIndex, places).map((marker) => [marker.key, marker.number]));
}

export type Bounds = { south: number; west: number; north: number; east: number };

/** The smallest box around the points (invalid ones skipped); null when there are none. */
export function boundsOf(points: readonly (LatLng | null | undefined)[]): Bounds | null {
  let bounds: Bounds | null = null;
  for (const point of points) {
    if (!isLatLng(point)) continue;
    bounds = bounds
      ? {
          south: Math.min(bounds.south, point.lat),
          west: Math.min(bounds.west, point.lng),
          north: Math.max(bounds.north, point.lat),
          east: Math.max(bounds.east, point.lng),
        }
      : { south: point.lat, west: point.lng, north: point.lat, east: point.lng };
  }
  return bounds;
}

/** A box that is a single point (one place, or the hotel only): center and zoom instead. */
export function isSinglePoint(bounds: Bounds): boolean {
  return bounds.south === bounds.north && bounds.west === bounds.east;
}

export type MapLoadStatus = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * Whether the day map card is on the page. Hidden, with no message, when there is no
 * browser key, the Maps script failed (load error, bad key, quota), or there is nothing
 * to show (no hotel position and no located place).
 */
export function isDayMapShown(input: {
  apiKey: string | undefined;
  status: MapLoadStatus;
  hasPoints: boolean;
}): boolean {
  return Boolean(input.apiKey?.trim()) && input.status !== 'failed' && input.hasPoints;
}

/** The place card's day ("YYYY-MM-DD") and time for a schedule item (as the panel opens it). */
export function scheduledOf(
  item: Pick<ScheduleEntry, 'dayIndex' | 'time'>,
  days: readonly { iso: string }[],
): { isoDate: string; time?: string } | undefined {
  const day = days[item.dayIndex];
  return day ? { isoDate: day.iso, time: item.time } : undefined;
}

/**
 * A click on a map pin: the place card to open, with the item's day and time, or null
 * (the hotel pin, or a pin whose item or place is no longer there).
 */
export function markerCardTarget<P>(
  pinKey: string,
  items: readonly ScheduleEntry[],
  days: readonly { iso: string }[],
  places: ReadonlyMap<string, P>,
): { place: P; scheduled: { isoDate: string; time?: string } | undefined } | null {
  const item = items.find((entry) => entry.kind === 'place' && entryKey(entry) === pinKey);
  if (!item || item.kind !== 'place') return null;
  const place = places.get(item.placeId);
  if (!place) return null;
  return { place, scheduled: scheduledOf(item, days) };
}
