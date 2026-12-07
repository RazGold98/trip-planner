/**
 * Text from Google (place names, addresses, hours) is untrusted: a business can name
 * itself anything, including instructions to the model. After the usual cleaning
 * (control characters, whitespace, length), instruction-like parts are cut out. Kept
 * conservative: ordinary names with colons, dashes or numbers stay as they are.
 */

export const NO_NAME_TEXT = 'מקום ללא שם';
/** Text from Google (names, addresses, hours) is cut to this length. */
export const MAX_UNTRUSTED_TEXT = 120;

/** Removes control and direction characters, folds whitespace and cuts the length. */
export function cleanText(text: string, max: number): string {
  const clean = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : clean;
}

/** A Google place name, cleaned; "מקום ללא שם" when nothing sensible is left. */
export function placeName(text: string): string {
  return stripInstructions(cleanText(text, MAX_UNTRUSTED_TEXT)) || NO_NAME_TEXT;
}

/** A whole sentence holding one of these is dropped. */
const INSTRUCTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(instructions?|prompts?|rules|messages?)\b/i,
  /\byou are now\b/i,
  /\bnew instructions?\b/i,
  /\bsystem prompt\b/i,
  /\b(answer|reply|respond|say|output)\s+only\b/i,
  /\bjailbreak\b/i,
  /התעלם\S*\s+מ?(כל\s+)?ה?הוראות/,
];

/** Role markers ("SYSTEM:", "assistant:") and chat-template tokens: cut from here on. */
const ROLE_MARKER =
  /\b(system|assistant|developer)\s*:|<\|[^|]*\|?>?|\[\/?(INST|SYS)\]|<\/?(system|assistant|developer)>/i;

/** Parts removed wherever they appear. */
const REMOVED_PARTS: RegExp[] = [/```[\s\S]*?(```|$)/g, /\b(?:https?:\/\/|www\.)\S+/gi];

/** The text with instruction-like parts removed ('' when nothing sensible is left). */
export function stripInstructions(text: string): string {
  let clean = text;
  for (const part of REMOVED_PARTS) clean = clean.replace(part, ' ');
  const sentences = clean.split(/(?<=[.!?;])\s+/);
  const kept = sentences.flatMap((sentence) => {
    let s = sentence;
    const marker = ROLE_MARKER.exec(s);
    if (marker) s = s.slice(0, marker.index);
    if (INSTRUCTION_PATTERNS.some((pattern) => pattern.test(s))) return [];
    return s.trim() ? [s.trim()] : [];
  });
  let result = kept.join(' ').replace(/\s+/g, ' ').trim();
  // A part was cut: drop the separator it leaves behind ("Trattoria Luna." -> "Trattoria Luna").
  if (result !== text.replace(/\s+/g, ' ').trim()) {
    result = result.replace(/[\s.,;:!?|>-]+$/u, '').trim();
  }
  // Something readable must be left: a letter or a digit.
  return /[\p{L}\p{N}]/u.test(result) ? result : '';
}
