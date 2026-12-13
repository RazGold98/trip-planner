/**
 * The position picker ("איפה להכניס את ...?"): where a stop can go in a day, and the
 * time to suggest there. Pure: no React. The suggestion is only shown in an editable
 * field; nothing here sets a time.
 */

const LATEST = 23 * 60 + 45;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toMinutes(time: string | undefined): number | undefined {
  const match = time ? TIME.exec(time) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

function toTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * The suggested time between two neighbours ("HH:MM", or undefined for none):
 * - both have a time (the next one later): halfway, rounded to 15 minutes;
 * - only the one before has a time: an hour after it, at most 23:45;
 * - otherwise: none.
 */
export function suggestTime(before?: string, after?: string): string | undefined {
  const start = toMinutes(before);
  const end = toMinutes(after);
  if (start === undefined) return undefined;
  if (end !== undefined && end > start) {
    return toTime(Math.min(Math.round((start + end) / 2 / 15) * 15, LATEST));
  }
  return toTime(Math.min(start + 60, LATEST));
}

/** One place to insert: before the entry at `index` (the end when index = length). */
export type PickerSlot = { index: number; atEnd: boolean; suggested?: string };

/**
 * The slots of a day's list (the moving entry already left out): before each entry and
 * at the end, each with its suggested time.
 */
export function pickerSlots(list: readonly { time?: string }[]): PickerSlot[] {
  return Array.from({ length: list.length + 1 }, (_, index) => ({
    index,
    atEnd: index === list.length,
    suggested: suggestTime(list[index - 1]?.time, list[index]?.time),
  }));
}
