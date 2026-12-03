/**
 * Country name -> ISO 3166-1 alpha-2 code, on the client only.
 * Names come from Intl.DisplayNames (Hebrew and English) plus a few common aliases.
 * Used only to pick a decorative flag; an unknown name simply has no flag.
 */

/** Common alternatives that Intl.DisplayNames does not produce. */
const ALIASES: Record<string, string> = {
  // United States
  ארהב: 'US',
  'ארצות הברית של אמריקה': 'US',
  אמריקה: 'US',
  usa: 'US',
  us: 'US',
  'united states of america': 'US',
  america: 'US',
  // United Kingdom
  אנגליה: 'GB',
  'הממלכה המאוחדת': 'GB',
  סקוטלנד: 'GB',
  וויילס: 'GB',
  ויילס: 'GB',
  uk: 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  // Czechia
  'הרפובליקה הצכית': 'CZ',
  'czech republic': 'CZ',
  // United Arab Emirates
  'איחוד האמירויות': 'AE',
  האמירויות: 'AE',
  אמירויות: 'AE',
  דובאי: 'AE',
  uae: 'AE',
  emirates: 'AE',
  // Others with a well-known second name
  turkey: 'TR',
  holland: 'NL',
  'דרום קוריאה': 'KR',
  korea: 'KR',
  'ivory coast': 'CI',
  'קפריסין היוונית': 'CY',
};

/** Regions Intl knows that are not countries. */
const NOT_COUNTRIES = new Set(['ZZ', 'QO', 'EU', 'EZ', 'UN']);

/**
 * Lower-case, no accents or niqqud, no quotes/geresh/apostrophes, other
 * punctuation as spaces: "צ׳כיה", "צ'כיה" and "  Czechia. " compare equal to their plain form.
 */
export function normalizeCountryName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['"`‘’“”׳״´]/g, '')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

let lookup: Map<string, string> | undefined;

function buildLookup(): Map<string, string> {
  const map = new Map<string, string>();
  const add = (name: string | undefined, code: string) => {
    if (!name) return;
    const key = normalizeCountryName(name);
    if (key && !map.has(key)) map.set(key, code);
  };

  if (typeof Intl !== 'undefined' && 'DisplayNames' in Intl) {
    const namers = [
      new Intl.DisplayNames(['he'], { type: 'region', fallback: 'none' }),
      new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' }),
      new Intl.DisplayNames(['en'], { type: 'region', style: 'short', fallback: 'none' }),
    ];
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        if (NOT_COUNTRIES.has(code)) continue;
        for (const namer of namers) {
          let name: string | undefined;
          try {
            name = namer.of(code);
          } catch {
            name = undefined;
          }
          if (name && name !== code) add(name, code);
        }
      }
    }
  }

  for (const [name, code] of Object.entries(ALIASES)) add(name, code);
  return map;
}

export function countryCodeFromName(name: string): string | undefined {
  const key = normalizeCountryName(name);
  if (!key) return undefined;
  lookup ??= buildLookup();
  return lookup.get(key);
}
