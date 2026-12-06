/**
 * The bot's messages as Telegram HTML. Pure functions: every dynamic value is escaped,
 * and long days are split under Telegram's 4096 character limit without cutting a line.
 */

/** Telegram's limit on one message's text. */
export const TELEGRAM_MESSAGE_LIMIT = 4096;
export const GOOGLE_SOURCE_LINE = 'מקור נתוני המקומות: Google Maps';
export const EMPTY_DAY_TEXT = 'אין פעילויות ביום הזה';
export const UNKNOWN_PLACE_NAME = 'מקום (השם לא זמין כרגע)';
/** Place names are Google's; very long ones are shortened for the message. */
const MAX_NAME_LENGTH = 120;

export type BlockKind = 'AIRPORT_ARRIVAL' | 'REST' | 'NAP' | 'CUSTOM';

export type DayEntry =
  | { kind: 'place'; placeId: string; name?: string; time?: string; note?: string }
  | { kind: 'block'; blockType: BlockKind; title?: string; time?: string; note?: string };

const BLOCK_LABELS: Record<Exclude<BlockKind, 'CUSTOM'>, string> = {
  AIRPORT_ARRIVAL: '✈️ הגעה מהשדה',
  REST: '😴 מנוחה',
  NAP: '🛌 שנ״צ',
};

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** A Google Maps link for the place (Maps URLs; the name is the fallback search). */
export function mapsUrl(placeId: string, name?: string): string {
  const query = encodeURIComponent(name ?? 'place');
  return `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(placeId)}`;
}

function shorten(text: string, max: number): string {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : text;
}

/** The label of a block (custom blocks: their own title). */
export function blockText(entry: Extract<DayEntry, { kind: 'block' }>): string {
  if (entry.blockType === 'CUSTOM') return `📌 ${entry.title?.trim() || 'בלוק חופשי'}`;
  return BLOCK_LABELS[entry.blockType];
}

/** One entry: "09:30 · name" (the name links to the map), then the note on its own line. */
export function formatEntry(entry: DayEntry): string {
  let main: string;
  if (entry.kind === 'place') {
    const name = entry.name?.trim() ? shorten(entry.name.trim(), MAX_NAME_LENGTH) : undefined;
    const href = escapeHtml(mapsUrl(entry.placeId, name));
    main = `<a href="${href}">${escapeHtml(name ?? UNKNOWN_PLACE_NAME)}</a>`;
  } else {
    main = escapeHtml(blockText(entry));
  }
  const line = entry.time ? `<b>${escapeHtml(entry.time)}</b> · ${main}` : `• ${main}`;
  return entry.note?.trim() ? `${line}\n<i>${escapeHtml(entry.note.trim())}</i>` : line;
}

/**
 * The messages for one day: a bold title, one entry per item, and the Google source line
 * in every message that lists a place. A day that does not fit in one message continues
 * in the next (whole entries only), with "(המשך)" after the title. With `tripLabel`, every
 * message starts with "טיול: <label>".
 */
export function formatDay(
  title: string,
  entries: readonly DayEntry[],
  options: { limit?: number; tripLabel?: string } = {},
): string[] {
  const limit = options.limit ?? TELEGRAM_MESSAGE_LIMIT;
  // Every message names the trip first, so the user always knows which trip they see.
  const tripLine = options.tripLabel ? `${tripLineText(options.tripLabel)}\n` : '';
  const heading = `${tripLine}<b>${escapeHtml(title)}</b>`;
  if (entries.length === 0) return [`${heading}\n\n${EMPTY_DAY_TEXT}`];

  const footer = `\n\n<i>${GOOGLE_SOURCE_LINE}</i>`;
  const continued = `${tripLine}<b>${escapeHtml(title)} (המשך)</b>`;
  const messages: string[] = [];
  let head = heading;
  let lines: string[] = [];
  let hasPlace = false;

  const build = (withPlace: boolean, body: string[]) =>
    `${head}\n\n${body.join('\n')}${withPlace ? footer : ''}`;

  for (const entry of entries) {
    const text = formatEntry(entry);
    const isPlace = entry.kind === 'place';
    const candidate = build(hasPlace || isPlace, [...lines, text]);
    if (candidate.length > limit && lines.length > 0) {
      messages.push(build(hasPlace, lines));
      head = continued;
      lines = [];
      hasPlace = false;
    }
    lines.push(text);
    hasPlace ||= isPlace;
  }
  messages.push(build(hasPlace, lines));
  return messages;
}

/** "טיול: תל אביב, ישראל · 10–12.12" (the first line of schedule and day messages). */
export function tripLineText(label: string): string {
  return `טיול: ${escapeHtml(label)}`;
}

/** The text of a day button: "יום 1 · 10.12". */
export function dayButtonText(index: number, date: string): string {
  return `יום ${index + 1} · ${date}`;
}

/** "d:<tripId>:<dayIndex>" (well under Telegram's 64 bytes). */
export function dayCallbackData(tripId: string, dayIndex: number): string {
  return `d:${tripId}:${dayIndex}`;
}

/** The trip and day of a day button, or null for anything else. */
export function parseDayCallback(data: string): { tripId: string; dayIndex: number } | null {
  const match = /^d:([a-f0-9]{24}):(\d{1,3})$/.exec(data);
  return match ? { tripId: match[1], dayIndex: Number(match[2]) } : null;
}
