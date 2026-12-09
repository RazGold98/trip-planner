import { useSyncExternalStore } from 'react';
import type { LatLng } from '../../utils/day-map';

/**
 * What the day map shares with the rest of the page:
 * - area: the hotel position and the radius picked in the attractions bank (set by the bank);
 * - focus: the schedule entry picked on the map ("map": the panel highlights its row)
 *   or in the panel ("panel": the map centers on it). `seq` repeats a pick of the same entry.
 */
export type DayMapArea = { tripId: string; hotel: LatLng | null; radiusKm: number };
export type DayMapFocus = { key: string; from: 'map' | 'panel'; seq: number };

let area: DayMapArea | null = null;
let focus: DayMapFocus | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function reportDayMapArea(next: DayMapArea) {
  if (
    area &&
    area.tripId === next.tripId &&
    area.radiusKm === next.radiusKm &&
    area.hotel?.lat === next.hotel?.lat &&
    area.hotel?.lng === next.hotel?.lng
  ) {
    return;
  }
  area = next;
  emit();
}

export function focusDayMapEntry(key: string | null, from: DayMapFocus['from'] = 'panel') {
  if (key === null && focus === null) return;
  seq += 1;
  focus = key === null ? null : { key, from, seq };
  emit();
}

/** The bank's area for this trip (null before the bank loaded it). */
export function useDayMapArea(tripId: string): DayMapArea | null {
  const current = useSyncExternalStore(
    subscribe,
    () => area,
    () => null,
  );
  return current?.tripId === tripId ? current : null;
}

export function useDayMapFocus(): DayMapFocus | null {
  return useSyncExternalStore(
    subscribe,
    () => focus,
    () => null,
  );
}
