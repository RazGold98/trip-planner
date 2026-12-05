/**
 * The schedule as plain data and pure operations on it (no React, no network).
 * An entry holds only what the server stores: the place id and the user's choices.
 */

export const MAX_SCHEDULE_ITEMS = 60;
export const MAX_ITEMS_PER_DAY = 15;
export const MAX_NOTE_LENGTH = 200;

export type ScheduleEntry = {
  /** Set by the server after the first save. */
  itemId?: string;
  placeId: string;
  dayIndex: number;
  order: number;
  /** "HH:mm" */
  time?: string;
  note?: string;
};

export type ScheduleError = 'DUPLICATE' | 'DAY_FULL' | 'TRIP_FULL' | 'NOT_FOUND' | 'BAD_DAY';
export type ScheduleResult = { items: ScheduleEntry[]; error?: ScheduleError };

const byDayAndOrder = (a: ScheduleEntry, b: ScheduleEntry) =>
  a.dayIndex - b.dayIndex || a.order - b.order;

/** Sorted by day, then order; order rewritten as 0..n-1 within each day. */
export function normalize(items: readonly ScheduleEntry[]): ScheduleEntry[] {
  const sorted = [...items].sort(byDayAndOrder);
  const next = new Map<number, number>();
  return sorted.map((item) => {
    const order = next.get(item.dayIndex) ?? 0;
    next.set(item.dayIndex, order + 1);
    return item.order === order ? item : { ...item, order };
  });
}

/** Keeps the first entry of each place id. */
export function dedupe(items: readonly ScheduleEntry[]): ScheduleEntry[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.placeId) ? false : (seen.add(item.placeId), true)));
}

export function dayItems(items: readonly ScheduleEntry[], dayIndex: number): ScheduleEntry[] {
  return items.filter((item) => item.dayIndex === dayIndex).sort((a, b) => a.order - b.order);
}

/** Item count per day (index = day). */
export function dayCounts(items: readonly ScheduleEntry[], days: number): number[] {
  const counts = Array.from({ length: Math.max(0, days) }, () => 0);
  for (const item of items) if (item.dayIndex < counts.length) counts[item.dayIndex] += 1;
  return counts;
}

/** Puts `list` (one day, in the new order) back with the other days. */
function withDay(items: readonly ScheduleEntry[], dayIndex: number, list: ScheduleEntry[]) {
  const others = items.filter((item) => item.dayIndex !== dayIndex);
  return normalize([...others, ...list.map((item, order) => ({ ...item, dayIndex, order }))]);
}

/** Adds a place to a day (at `index`, default the end). One place once; limits apply. */
export function addItem(
  items: readonly ScheduleEntry[],
  placeId: string,
  dayIndex: number,
  days: number,
  index?: number,
): ScheduleResult {
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days) {
    return { items: [...items], error: 'BAD_DAY' };
  }
  if (items.some((item) => item.placeId === placeId))
    return { items: [...items], error: 'DUPLICATE' };
  if (items.length >= MAX_SCHEDULE_ITEMS) return { items: [...items], error: 'TRIP_FULL' };
  const list = dayItems(items, dayIndex);
  if (list.length >= MAX_ITEMS_PER_DAY) return { items: [...items], error: 'DAY_FULL' };
  const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, { placeId, dayIndex, order: at });
  return { items: withDay(items, dayIndex, list) };
}

export function removeItem(items: readonly ScheduleEntry[], placeId: string): ScheduleEntry[] {
  return normalize(items.filter((item) => item.placeId !== placeId));
}

/**
 * Moves a place to `dayIndex` at `index` (default the end of that day). Within the
 * same day it is a reorder. The day limit applies when changing day.
 */
export function moveItem(
  items: readonly ScheduleEntry[],
  placeId: string,
  dayIndex: number,
  days: number,
  index?: number,
): ScheduleResult {
  const current = items.find((item) => item.placeId === placeId);
  if (!current) return { items: [...items], error: 'NOT_FOUND' };
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days) {
    return { items: [...items], error: 'BAD_DAY' };
  }
  const target = dayItems(items, dayIndex).filter((item) => item.placeId !== placeId);
  if (current.dayIndex !== dayIndex && target.length >= MAX_ITEMS_PER_DAY) {
    return { items: [...items], error: 'DAY_FULL' };
  }
  const at = index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
  target.splice(at, 0, { ...current, dayIndex });
  const rest = items.filter((item) => item.placeId !== placeId);
  return { items: withDay(normalize(rest), dayIndex, target) };
}

/** Reorders within one day: the item at `from` goes to `to` (indexes in that day). */
export function reorderDay(
  items: readonly ScheduleEntry[],
  dayIndex: number,
  from: number,
  to: number,
): ScheduleEntry[] {
  const list = dayItems(items, dayIndex);
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) {
    return normalize(items);
  }
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return withDay(items, dayIndex, list);
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function setTime(
  items: readonly ScheduleEntry[],
  placeId: string,
  time: string | undefined,
) {
  return items.map((item) => {
    if (item.placeId !== placeId) return item;
    const next = { ...item };
    if (time && TIME.test(time)) next.time = time;
    else delete next.time;
    return next;
  });
}

/** Plain text, control characters removed, at most 200 characters; '' removes it. */
export function setNote(items: readonly ScheduleEntry[], placeId: string, note: string) {
  // eslint-disable-next-line no-control-regex
  const clean = Array.from(note.replace(/[\u0000-\u001f\u007f]/g, ' '))
    .slice(0, MAX_NOTE_LENGTH)
    .join('');
  return items.map((item) => {
    if (item.placeId !== placeId) return item;
    const next = { ...item };
    if (clean.trim()) next.note = clean;
    else delete next.note;
    return next;
  });
}

/**
 * "סדר לפי שעה": items with a time first, by time (stable), then the items without
 * a time in their current relative order.
 */
export function sortDayByTime(items: readonly ScheduleEntry[], dayIndex: number): ScheduleEntry[] {
  const list = dayItems(items, dayIndex);
  const timed = list
    .filter((item) => item.time)
    .sort((a, b) => (a.time as string).localeCompare(b.time as string));
  const untimed = list.filter((item) => !item.time);
  return withDay(items, dayIndex, [...timed, ...untimed]);
}

/** The server's answer as local state (only the stored fields). */
export function fromServer(serverItems: readonly ScheduleEntry[]): ScheduleEntry[] {
  return normalize(
    dedupe(
      serverItems.map(({ itemId, placeId, dayIndex, order, time, note }) => ({
        ...(itemId ? { itemId } : {}),
        placeId,
        dayIndex,
        order,
        ...(time ? { time } : {}),
        ...(note ? { note } : {}),
      })),
    ),
  );
}

/** Copies server item ids onto local items with the same place (local order kept). */
export function adoptItemIds(
  local: readonly ScheduleEntry[],
  server: readonly ScheduleEntry[],
): ScheduleEntry[] {
  const ids = new Map(server.filter((s) => s.itemId).map((s) => [s.placeId, s.itemId as string]));
  return local.map((item) => {
    const itemId = ids.get(item.placeId);
    return itemId && item.itemId !== itemId ? { ...item, itemId } : item;
  });
}

/** What PUT /schedule receives. */
export function toPayload(items: readonly ScheduleEntry[]) {
  return normalize(items).map(({ itemId, placeId, dayIndex, order, time, note }) => ({
    ...(itemId ? { itemId } : {}),
    placeId,
    dayIndex,
    order,
    ...(time ? { time } : {}),
    ...(note?.trim() ? { note: note.trim() } : {}),
  }));
}
