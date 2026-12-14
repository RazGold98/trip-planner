import { normalizeText } from '../destinations/destination-image-scoring';

/** Words that say nothing about which place it is ("The", "of", "di", "de la"...). */
const STOP_WORDS = new Set([
  'the',
  'of',
  'and',
  'at',
  'a',
  'an',
  'in',
  'on',
  'de',
  'di',
  'da',
  'del',
  'della',
  'dei',
  'delle',
  'des',
  'du',
  'la',
  'le',
  'les',
  'il',
  'lo',
  'el',
  'los',
  'las',
  'der',
  'die',
  'das',
  'het',
  'y',
  'e',
  'et',
  'und',
]);
/** Short forms written both ways ("St." / "Saint"). */
const SAME_WORD: Readonly<Record<string, string>> = {
  st: 'saint',
  ste: 'sainte',
  mt: 'mount',
  ft: 'fort',
};
/** Minimal token overlap (shared words / all words) for two names to be the same place. */
export const NAME_MATCH_THRESHOLD = 0.8;

/** Content words of a name: normalized, no stop words, short forms spelled out. */
export function nameTokens(name: string): string[] {
  return normalizeText(name)
    .split(' ')
    .filter((word) => word && !STOP_WORDS.has(word))
    .map((word) => SAME_WORD[word] ?? word);
}

/** The name, and the part before " - ", ",", "(" or "|" when there is one ("Pantheon, Rome"). */
function nameForms(name: string): string[] {
  const head = name.split(/\s[-–—|]\s|[,(|]/)[0]?.trim();
  return head && head !== name.trim() ? [name, head] : [name];
}

/** Shared words / all words of the two names (0 to 1). */
function overlap(a: string[], b: string[]): number {
  const left = new Set(a);
  const right = new Set(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / new Set([...left, ...right]).size;
}

/**
 * How closely a Wikidata label names the same place as the Google name (0 to 1):
 * accent- and case-insensitive, "The" and other small words ignored, the best of the
 * full name and its head ("Pantheon, Rome" → "Pantheon").
 */
export function nameMatchScore(googleName: string, label: string): number {
  let best = 0;
  for (const a of nameForms(googleName)) {
    for (const b of nameForms(label)) best = Math.max(best, overlap(nameTokens(a), nameTokens(b)));
  }
  return best;
}

/** True when the label is confidently the same place ("Central Park Zoo" is not "Central Park"). */
export function namesMatch(googleName: string, label: string): boolean {
  return nameMatchScore(googleName, label) >= NAME_MATCH_THRESHOLD;
}
