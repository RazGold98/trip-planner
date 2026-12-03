/**
 * The JSON value inside an LLM answer, or null when there is none that parses.
 * Models often wrap JSON in ```json fences or add a sentence before or after it.
 * Tries, in order (first success wins):
 *   1. the whole text, trimmed (plain JSON);
 *   2. the content of the first ``` fence (```json or a plain ```);
 *   3. the span from the first "{" to the last "}", then from the first "[" to the last "]".
 * Never throws. A valid JSON `null` counts as not found.
 */
export function extractJson(text: string): unknown | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const plain = tryParse(trimmed);
  if (plain !== undefined) return plain;

  const fence = /```(?:json)?[^\S\r\n]*\r?\n?([\s\S]*?)```/i.exec(trimmed);
  if (fence) {
    const fenced = tryParse(fence[1].trim());
    if (fenced !== undefined) return fenced;
  }

  for (const [open, close] of [
    ['{', '}'],
    ['[', ']'],
  ]) {
    const start = trimmed.indexOf(open);
    const end = trimmed.lastIndexOf(close);
    if (start !== -1 && end > start) {
      const span = tryParse(trimmed.slice(start, end + 1));
      if (span !== undefined) return span;
    }
  }

  return null;
}

/** The parsed value, or undefined when it does not parse or is JSON `null`. */
function tryParse(candidate: string): unknown {
  if (!candidate) return undefined;
  try {
    const value: unknown = JSON.parse(candidate);
    return value === null ? undefined : value;
  } catch {
    return undefined;
  }
}
