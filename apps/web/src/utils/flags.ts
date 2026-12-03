/**
 * Flag image URL for an ISO alpha-2 code. The URL table lives in its own chunk
 * (flag-urls.ts), loaded on first use, so the main bundle does not grow; each SVG
 * is a separate file that the browser fetches only when that flag is shown.
 */
export async function loadFlagUrl(code: string): Promise<string | undefined> {
  const { FLAG_URLS } = await import('./flag-urls');
  return FLAG_URLS[code.toLowerCase()];
}
