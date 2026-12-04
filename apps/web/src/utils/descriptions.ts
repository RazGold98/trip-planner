/** Places per descriptions request (the API accepts 40; 15 keeps one LLM answer short). */
export const DESCRIPTIONS_PER_REQUEST = 15;

/**
 * The ids that still need a description request: not answered yet and not already
 * requested. Order kept, duplicates removed.
 */
export function idsNeedingDescription(
  ids: readonly string[],
  answered: ReadonlySet<string>,
  requested: ReadonlySet<string>,
): string[] {
  const seen = new Set<string>();
  return ids.filter((id) => {
    if (seen.has(id) || answered.has(id) || requested.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** Splits a list into chunks of at most `size` items (size below 1 counts as 1). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const step = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += step) out.push(items.slice(i, i + step));
  return out;
}
