/** Lower case, trimmed, single spaces: "  Berlin " and "berlin" share one cache entry. */
export function destinationKey(city: string, country: string | undefined): string {
  const clean = (text: string | undefined) =>
    (text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return `${clean(city)}|${clean(country)}`;
}
