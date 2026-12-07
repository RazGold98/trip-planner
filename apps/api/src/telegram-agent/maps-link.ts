/**
 * Google Maps links built in code (Maps URLs, no API key, no Google request, no quota):
 * https://developers.google.com/maps/documentation/urls/get-started#search-action
 */

export const MAPS_SEARCH_URL = 'https://www.google.com/maps/search/?api=1';
/** Longest place name put in the link (characters). */
export const MAPS_NAME_MAX = 100;

/**
 * "https://www.google.com/maps/search/?api=1&query=<name>&query_place_id=<id>". Without a
 * name the place id is the query too (Maps opens the place by its id either way).
 */
export function buildMapsUrl({ placeId, name }: { placeId: string; name?: string }): string {
  const cleanName = name?.replace(/\s+/g, ' ').trim();
  const query = cleanName ? Array.from(cleanName).slice(0, MAPS_NAME_MAX).join('') : placeId;
  return `${MAPS_SEARCH_URL}&query=${encodeURIComponent(query)}&query_place_id=${encodeURIComponent(placeId)}`;
}

/** URLs in a text (http(s) or "www."), without trailing punctuation. */
export function findUrls(text: string): string[] {
  return (text.match(/\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi) ?? []).map(trimUrl);
}

function trimUrl(url: string): string {
  return url.replace(/[.,!?;:)\]}״"'׳]+$/u, '');
}

/**
 * Removes every URL that is not in `allowed` (exact match). Returns the text and how many
 * were removed. Allowed links stay exactly as they are.
 */
export function stripUnknownUrls(
  text: string,
  allowed: ReadonlySet<string>,
): { text: string; removed: number } {
  let removed = 0;
  const result = text.replace(/\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi, (match) => {
    const url = trimUrl(match);
    if (allowed.has(url)) return match;
    removed += 1;
    // Keep any trailing punctuation that was not part of the link.
    return match.slice(url.length);
  });
  return {
    text: removed > 0 ? result.replace(/[ \t]+\n/g, '\n').replace(/[ \t]{2,}/g, ' ') : result,
    removed,
  };
}
