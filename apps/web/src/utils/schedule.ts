/**
 * The schedule as plain data and pure operations on it (no React, no network).
 * An entry holds only what the server stores: a place id, or a block of the user's own
 * (arrival, rest, nap, custom title), plus the user's choices (day, order, time, note).
 */
import { type BlockType, blockTitle, cleanBlockTitle, isBlockType } from './blocks.ts';

export const MAX_SCHEDULE_ITEMS = 60;
export const MAX_ITEMS_PER_DAY = 15;
export const MAX_NOTE_LENGTH = 200;

type Common = {
  dayIndex: number;
  order: number;
  /** "HH:mm" */
  time?: string;
  note?: string;
};

export type PlaceEntry = Common & {
  kind: 'place';
  /** Set by the server after the first save. */
  itemId?: string;
  placeId: string;
};

export type BlockEntry = Common & {
  kind: 'block';
  /** Made by the page when the block is added (a UUID the server keeps). */
  itemId: string;
  blockType: BlockType;
  /** CUSTOM only. */
  title?: string;
};

export type ScheduleEntry = PlaceEntry | BlockEntry;

export type ScheduleError =
  'DUPLICATE' | 'DAY_FULL' | 'TRIP_FULL' | 'NOT_FOUND' | 'BAD_DAY' | 'BAD_TITLE';
export type ScheduleResult = { items: ScheduleEntry[]; error?: ScheduleError };

/** A stable local key: "place:<placeId>" or "block:<itemId>". */
export function entryKey(item: ScheduleEntry): string {
  return item.kind === 'place' ? `place:${item.placeId}` : `block:${item.itemId}`;
}

export const placeKey = (placeId: string) => `place:${placeId}`;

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

/** Keeps the first entry of each key (a place once; a block id once). */
export function dedupe(items: readonly ScheduleEntry[]): ScheduleEntry[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = entryKey(item);
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

export function dayItems(items: readonly ScheduleEntry[], dayIndex: number): ScheduleEntry[] {
  return items.filter((item) => item.dayIndex === dayIndex).sort((a, b) => a.order - b.order);
}

/** Item count per day (index = day), places and blocks. */
export function dayCounts(items: readonly ScheduleEntry[], days: number): number[] {
  const counts = Array.from({ length: Math.max(0, days) }, () => 0);
  for (const item of items) if (item.dayIndex < counts.length) counts[item.dayIndex] += 1;
  return counts;
}

/** Why nothing more can be added to a day (or undefined when it can). */
export function addError(
  items: readonly ScheduleEntry[],
  dayIndex: number,
  days: number,
): ScheduleError | undefined {
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days) return 'BAD_DAY';
  if (items.length >= MAX_SCHEDULE_ITEMS) return 'TRIP_FULL';
  if (dayItems(items, dayIndex).length >= MAX_ITEMS_PER_DAY) return 'DAY_FULL';
  return undefined;
}

/** Puts `list` (one day, in the new order) back with the other days. */
function withDay(items: readonly ScheduleEntry[], dayIndex: number, list: ScheduleEntry[]) {
  const others = items.filter((item) => item.dayIndex !== dayIndex);
  return normalize([...others, ...list.map((item, order) => ({ ...item, dayIndex, order }))]);
}

function insert(
  items: readonly ScheduleEntry[],
  entry: ScheduleEntry,
  dayIndex: number,
  index?: number,
): ScheduleEntry[] {
  const list = dayItems(items, dayIndex);
  const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, { ...entry, dayIndex, order: at });
  return withDay(items, dayIndex, list);
}

/** Adds a place to a day (at `index`, default the end). One place once; limits apply. */
export function addItem(
  items: readonly ScheduleEntry[],
  placeId: string,
  dayIndex: number,
  days: number,
  index?: number,
): ScheduleResult {
  const bad = addError(items, dayIndex, days);
  if (bad === 'BAD_DAY') return { items: [...items], error: bad };
  if (items.some((item) => item.kind === 'place' && item.placeId === placeId)) {
    return { items: [...items], error: 'DUPLICATE' };
  }
  if (bad) return { items: [...items], error: bad };
  return {
    items: insert(items, { kind: 'place', placeId, dayIndex, order: 0 }, dayIndex, index),
  };
}

/**
 * Adds a block at the end of a day (or at `index`). The same type may repeat. CUSTOM
 * needs a title (cleaned, at most 40 characters); other types never keep one.
 */
export function addBlock(
  items: readonly ScheduleEntry[],
  block: { itemId: string; blockType: BlockType; title?: string },
  dayIndex: number,
  days: number,
  index?: number,
): ScheduleResult {
  const bad = addError(items, dayIndex, days);
  if (bad) return { items: [...items], error: bad };
  const entry: BlockEntry = {
    kind: 'block',
    itemId: block.itemId,
    blockType: block.blockType,
    dayIndex,
    order: 0,
  };
  if (block.blockType === 'CUSTOM') {
    const title = cleanBlockTitle(block.title ?? '');
    if (!title) return { items: [...items], error: 'BAD_TITLE' };
    entry.title = title;
  }
  if (items.some((item) => item.itemId === block.itemId)) {
    return { items: [...items], error: 'DUPLICATE' };
  }
  return { items: insert(items, entry, dayIndex, index) };
}

export function removeItem(items: readonly ScheduleEntry[], key: string): ScheduleEntry[] {
  return normalize(items.filter((item) => entryKey(item) !== key));
}

/**
 * Moves an item to `dayIndex` at `index` (default the end of that day). Within the
 * same day it is a reorder. The day limit applies when changing day.
 */
export function moveItem(
  items: readonly ScheduleEntry[],
  key: string,
  dayIndex: number,
  days: number,
  index?: number,
): ScheduleResult {
  const current = items.find((item) => entryKey(item) === key);
  if (!current) return { items: [...items], error: 'NOT_FOUND' };
  if (!Number.isInteger(dayIndex) || dayIndex < 0 || dayIndex >= days) {
    return { items: [...items], error: 'BAD_DAY' };
  }
  const target = dayItems(items, dayIndex).filter((item) => entryKey(item) !== key);
  if (current.dayIndex !== dayIndex && target.length >= MAX_ITEMS_PER_DAY) {
    return { items: [...items], error: 'DAY_FULL' };
  }
  const at = index === undefined ? target.length : Math.max(0, Math.min(index, target.length));
  target.splice(at, 0, { ...current, dayIndex });
  const rest = items.filter((item) => entryKey(item) !== key);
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

function update(
  items: readonly ScheduleEntry[],
  key: string,
  change: (item: ScheduleEntry) => ScheduleEntry,
): ScheduleEntry[] {
  return items.map((item) => (entryKey(item) === key ? change(item) : item));
}

export function setTime(items: readonly ScheduleEntry[], key: string, time: string | undefined) {
  return update(items, key, (item) => {
    const next = { ...item };
    if (time && TIME.test(time)) next.time = time;
    else delete next.time;
    return next;
  });
}

/** Plain text, control characters removed, at most 200 characters; '' removes it. */
export function setNote(items: readonly ScheduleEntry[], key: string, note: string) {
  const clean = Array.from(
    // eslint-disable-next-line no-control-regex
    note.replace(/[\u0000-\u001f\u007f]/g, ' '),
  )
    .slice(0, MAX_NOTE_LENGTH)
    .join('');
  return update(items, key, (item) => {
    const next = { ...item };
    if (clean.trim()) next.note = clean;
    else delete next.note;
    return next;
  });
}

/** Renames a CUSTOM block. An empty title is refused (the old one stays). */
export function setTitle(items: readonly ScheduleEntry[], key: string, title: string) {
  const clean = cleanBlockTitle(title);
  if (!clean) return { items: [...items], error: 'BAD_TITLE' as const };
  return {
    items: update(items, key, (item) =>
      item.kind === 'block' && item.blockType === 'CUSTOM' ? { ...item, title: clean } : item,
    ),
  };
}

/**
 * "סדר לפי שעה": items with a time first, by time (stable), then the items without
 * a time in their current relative order. Places and blocks alike.
 */
export function sortDayByTime(items: readonly ScheduleEntry[], dayIndex: number): ScheduleEntry[] {
  const list = dayItems(items, dayIndex);
  const timed = list
    .filter((item) => item.time)
    .sort((a, b) => (a.time as string).localeCompare(b.time as string));
  const untimed = list.filter((item) => !item.time);
  return withDay(items, dayIndex, [...timed, ...untimed]);
}

/** One server item (any shape) as a local entry; items without a kind are places. */
type ServerItem = {
  itemId?: string;
  kind?: string;
  placeId?: string;
  blockType?: string;
  title?: string;
  dayIndex: number;
  order: number;
  time?: string;
  note?: string;
};

/** The server's answer as local state (only the stored fields). */
export function fromServer(serverItems: readonly ServerItem[]): ScheduleEntry[] {
  const entries = serverItems.flatMap((raw): ScheduleEntry[] => {
    const common = {
      dayIndex: raw.dayIndex,
      order: raw.order,
      ...(raw.time ? { time: raw.time } : {}),
      ...(raw.note ? { note: raw.note } : {}),
    };
    if (raw.kind === 'block') {
      if (!raw.itemId || !isBlockType(raw.blockType)) return [];
      return [
        {
          kind: 'block',
          itemId: raw.itemId,
          blockType: raw.blockType,
          ...(raw.blockType === 'CUSTOM' && raw.title ? { title: raw.title } : {}),
          ...common,
        },
      ];
    }
    if (!raw.placeId) return [];
    return [
      {
        kind: 'place',
        ...(raw.itemId ? { itemId: raw.itemId } : {}),
        placeId: raw.placeId,
        ...common,
      },
    ];
  });
  return normalize(dedupe(entries));
}

/** Copies server item ids onto local places with the same place id (local order kept). */
export function adoptItemIds(
  local: readonly ScheduleEntry[],
  server: readonly ServerItem[],
): ScheduleEntry[] {
  const ids = new Map(
    server
      .filter((s) => s.kind !== 'block' && s.placeId && s.itemId)
      .map((s) => [s.placeId as string, s.itemId as string]),
  );
  return local.map((item) => {
    if (item.kind !== 'place') return item;
    const itemId = ids.get(item.placeId);
    return itemId && item.itemId !== itemId ? { ...item, itemId } : item;
  });
}

/** What PUT /schedule receives. */
export function toPayload(items: readonly ScheduleEntry[]) {
  return normalize(items).map((item) => {
    const common = {
      dayIndex: item.dayIndex,
      order: item.order,
      ...(item.time ? { time: item.time } : {}),
      ...(item.note?.trim() ? { note: item.note.trim() } : {}),
    };
    if (item.kind === 'block') {
      return {
        kind: 'block' as const,
        itemId: item.itemId,
        blockType: item.blockType,
        ...(item.blockType === 'CUSTOM' && item.title ? { title: item.title } : {}),
        ...common,
      };
    }
    return {
      kind: 'place' as const,
      ...(item.itemId ? { itemId: item.itemId } : {}),
      placeId: item.placeId,
      ...common,
    };
  });
}

/** The line shown for a scheduled place without card data. */
export const MISSING_PLACE_TEXTS = {
  unavailable: 'המקום כבר לא זמין',
  failed: 'לא הצלחנו לטעון את המקום כרגע, נסו שוב מאוחר יותר',
} as const;

/** A readable name for an entry: the place's, a block's title, or a neutral word. */
export function entryName(
  item: ScheduleEntry,
  place: { name: string } | undefined,
  missing: keyof typeof MISSING_PLACE_TEXTS | undefined,
): string {
  if (item.kind === 'block') return blockTitle(item);
  return place?.name ?? (missing === 'unavailable' ? MISSING_PLACE_TEXTS.unavailable : 'פעילות');
}

/**
 * A resolve answer without a place. `unavailable` (Google says the place is gone or it
 * fails verification) is remembered for the session; anything else is a failure for now
 * (cap reached, Google down), not remembered, so the next load of the schedule asks again.
 */
export function missingOutcome(result: { unavailable?: true; lookupFailed?: true }): {
  reason: keyof typeof MISSING_PLACE_TEXTS;
  remember: boolean;
} {
  return result.unavailable
    ? { reason: 'unavailable', remember: true }
    : { reason: 'failed', remember: false };
}
