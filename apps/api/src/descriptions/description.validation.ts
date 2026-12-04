/**
 * Checks for one model-written description. A description is accepted exactly as
 * written or rejected (then the template is shown); it is never partly fixed.
 */

export const MAX_DESCRIPTION_LENGTH = 90;

export const REJECTION_REASONS = [
  'EMPTY',
  'TOO_LONG',
  'MULTIPLE_SENTENCES',
  'URL',
  'FOREIGN_NUMBER',
  'FORBIDDEN_WORD',
  'NOT_HEBREW',
  'UNKNOWN_ID',
  'DUPLICATE_ID',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export type DescriptionCheck =
  { ok: true } | { ok: false; reason: RejectionReason; detail?: string };

/**
 * Hebrew words (matched at the start of a word, after up to two prefix letters such
 * as ו, ה, ב, ל, מ, ש, כ) that make a claim we cannot back with Google data.
 */
export const FORBIDDEN_HEBREW = [
  'מפורסם',
  'פופולרי',
  'פופולארי',
  'מומלץ',
  'מומלצ',
  'מצוין',
  'מצוינ',
  'מושלם',
  'אגדי',
  'כוכב',
  'דירוג',
  'מדורג',
  'מחיר',
  'זול',
  'יקר',
  'שעות',
  'פתוח',
  'סגור',
  'ביקורת',
  'ביקורות',
  'פרס',
  'שנת',
  'מדהים',
  'מיוחד',
  'אהוב',
  'שווה',
] as const;

/** Whole Hebrew words only (also after prefixes): "הכי" must not match "הכיכר". */
export const FORBIDDEN_HEBREW_EXACT = ['הכי', 'ביותר'] as const;

/** Legitimate words that start like a forbidden one. */
const HEBREW_ALLOWED = new Set(['פרסית', 'פרסי', 'פרסיים', 'פרסיות', 'שוות', 'שווי']);

export const FORBIDDEN_ENGLISH =
  /\b(best|famous|popular|amazing|awesome|incredible|stunning|must|top|rated|rating|review|reviews|price|prices|cheap|expensive|award|awards|open|closed|hours|legendary|perfect|iconic)\b|#\s*1/i;

const HEBREW_PREFIXES = new Set(['ו', 'ה', 'ב', 'ל', 'מ', 'ש', 'כ']);
const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|org|net|io|co|info|html?|il)\b)/i;

/** The distance in both forms a description may use: "362" and "0.4" (or "1.2", "3"). */
export function allowedNumbers(distanceMeters: number): Set<string> {
  const meters = String(Math.round(distanceMeters));
  const km = String(Number((distanceMeters / 1000).toFixed(1)));
  return new Set([meters, km, km.replace('.', ',')]);
}

function hebrewForbiddenWord(text: string): string | undefined {
  const words = text.split(/[^א-ת׳״'"]+/).filter(Boolean);
  for (const raw of words) {
    const word = raw.replace(/['"׳״]/g, '');
    for (let cut = 0; cut <= 2 && cut < word.length; cut += 1) {
      if (cut > 0 && !HEBREW_PREFIXES.has(word[cut - 1])) break;
      const rest = word.slice(cut);
      if (HEBREW_ALLOWED.has(rest)) break;
      const exact = FORBIDDEN_HEBREW_EXACT.find((w) => rest === w);
      if (exact) return exact;
      const start = FORBIDDEN_HEBREW.find((w) => rest.startsWith(w));
      if (start) return start;
    }
  }
  return undefined;
}

/** All checks on one description, in order. */
export function checkDescription(text: unknown, distanceMeters: number): DescriptionCheck {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: 'EMPTY' };
  if (Array.from(text).length > MAX_DESCRIPTION_LENGTH) return { ok: false, reason: 'TOO_LONG' };

  // Before the sentence check: the dots of a URL are not sentence ends.
  if (URL_LIKE.test(text)) return { ok: false, reason: 'URL' };

  // A sentence end (.!?) followed by more text, or a line break: more than one sentence.
  // A dot between digits ("1.2") is a decimal point, not a sentence end.
  const sentences = text
    .split(/(?<!\d)[.!?…]+|[.!?…]+(?!\d)|\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (sentences.length > 1) return { ok: false, reason: 'MULTIPLE_SENTENCES' };

  const allowed = allowedNumbers(distanceMeters);
  for (const number of text.match(/\d+(?:[.,]\d+)?/g) ?? []) {
    if (!allowed.has(number)) return { ok: false, reason: 'FOREIGN_NUMBER', detail: number };
  }

  const english = FORBIDDEN_ENGLISH.exec(text);
  if (english) return { ok: false, reason: 'FORBIDDEN_WORD', detail: english[0] };
  const hebrew = hebrewForbiddenWord(text);
  if (hebrew) return { ok: false, reason: 'FORBIDDEN_WORD', detail: hebrew };

  const letters = text.match(/\p{L}/gu) ?? [];
  const hebrewLetters = text.match(/[א-ת]/g) ?? [];
  if (letters.length === 0 || hebrewLetters.length / letters.length <= 0.5) {
    return { ok: false, reason: 'NOT_HEBREW' };
  }
  return { ok: true };
}
