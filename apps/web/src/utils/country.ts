/**
 * Country name -> ISO 3166-1 alpha-2 code, on the client only. Used only to pick a
 * decorative flag; an unknown name simply has no flag.
 *
 * Names come from Intl.DisplayNames in several languages plus a table of common
 * alternatives. Retired codes (DD for East Germany, VD for North Vietnam, BU for Burma...)
 * are skipped: the browser still names DD "Germany", and DD has no flag file.
 */

/** Languages whose country names are matched (users type in Hebrew or English, sometimes the local name). */
const LOCALES = ['he', 'en', 'de', 'fr', 'es', 'it', 'ru', 'ar'] as const;

/** Common alternatives Intl.DisplayNames does not produce (keys are normalized on load). */
const ALIASES: Record<string, string> = {
  // United States
  ארהב: 'US',
  'ארצות הברית של אמריקה': 'US',
  אמריקה: 'US',
  'ארצות הברית': 'US',
  usa: 'US',
  us: 'US',
  'u s': 'US',
  'u s a': 'US',
  'united states of america': 'US',
  america: 'US',
  // United Kingdom
  אנגליה: 'GB',
  'הממלכה המאוחדת': 'GB',
  'בריטניה הגדולה': 'GB',
  סקוטלנד: 'GB',
  וויילס: 'GB',
  ויילס: 'GB',
  uk: 'GB',
  'u k': 'GB',
  'great britain': 'GB',
  britain: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  // Germany
  גרמניה: 'DE',
  deutschland: 'DE',
  'federal republic of germany': 'DE',
  // Czechia
  צכיה: 'CZ',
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
  turkiye: 'TR',
  טורקיה: 'TR',
  holland: 'NL',
  'the netherlands': 'NL',
  'דרום קוריאה': 'KR',
  korea: 'KR',
  'south korea': 'KR',
  'republic of korea': 'KR',
  'ivory coast': 'CI',
  'קפריסין היוונית': 'CY',
  russia: 'RU',
  'russian federation': 'RU',
  vietnam: 'VN',
  'viet nam': 'VN',
  burma: 'MM',
  'hong kong': 'HK',
  macau: 'MO',
  'north macedonia': 'MK',
  macedonia: 'MK',
  'cape verde': 'CV',
  swaziland: 'SZ',
  'east timor': 'TL',
  'vatican city': 'VA',
};

/** Regions Intl knows that are not countries. */
const NOT_COUNTRIES = new Set(['ZZ', 'QO', 'EU', 'EZ', 'UN']);

/**
 * Lower-case, no accents or niqqud (NFKD), no quotes/geresh/gershayim/apostrophes,
 * other punctuation as spaces, trimmed: "צ׳כיה", "צ'כיה" and "  Czechia. " compare
 * equal to their plain forms. Bidi marks (often pasted with Hebrew text) are removed.
 */
export function normalizeCountryName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[‎‏‪-‮⁦-⁩]/g, '')
    .toLowerCase()
    .replace(/['"`‘’“”׳״´]/g, '')
    .replace(/[\p{P}\p{S}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** false for retired codes such as DD (now DE) or VD (now VN). */
function isCurrentCode(code: string): boolean {
  try {
    return Intl.getCanonicalLocales(`und-${code}`)[0] === `und-${code}`;
  } catch {
    return false;
  }
}

let lookup: Map<string, string> | undefined;

function buildLookup(): Map<string, string> {
  const map = new Map<string, string>();
  const add = (name: string | undefined, code: string, override = false) => {
    if (!name) return;
    const key = normalizeCountryName(name);
    if (key && (override || !map.has(key))) map.set(key, code);
  };

  if (typeof Intl !== 'undefined' && 'DisplayNames' in Intl) {
    const namers: Intl.DisplayNames[] = [];
    for (const locale of LOCALES) {
      for (const style of ['long', 'short'] as const) {
        try {
          namers.push(new Intl.DisplayNames([locale], { type: 'region', style, fallback: 'none' }));
        } catch {
          // A browser without this locale's data: skip it.
        }
      }
    }
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        if (NOT_COUNTRIES.has(code)) continue;
        const names = namers.map((namer) => {
          try {
            return namer.of(code);
          } catch {
            return undefined;
          }
        });
        // Unknown to every locale, or a retired code: skip.
        if (names.every((name) => !name || name === code) || !isCurrentCode(code)) continue;
        for (const name of names) {
          if (name && name !== code) add(name, code);
        }
      }
    }
  }

  // Aliases win over generated names (e.g. "us" is also a word in some locales).
  for (const [name, code] of Object.entries(ALIASES)) add(name, code, true);
  return map;
}

export function countryCodeFromName(name: string): string | undefined {
  const key = normalizeCountryName(name);
  if (!key) return undefined;
  lookup ??= buildLookup();
  return lookup.get(key);
}

/** The last comma-separated part of a text, e.g. the country at the end of an address. */
function lastSegment(text: string | undefined): string | undefined {
  if (!text?.includes(',')) return undefined;
  const parts = text.split(',');
  return parts[parts.length - 1];
}

export type TripPlace = {
  destinationCountry?: string;
  destinationCity?: string;
  hotelAddress?: string;
};

const warned = new Set<string>();

/**
 * The trip's country code, trying in order: destinationCountry, the last part of
 * hotelAddress (our hotel addresses end with the country), and the last part of
 * destinationCity when it has a comma. undefined when nothing matches.
 */
export function countryCodeForTrip(trip: TripPlace): string | undefined {
  const candidates = [
    trip.destinationCountry,
    // Without a comma the whole address is not a country; lastSegment returns undefined then.
    lastSegment(trip.hotelAddress),
    lastSegment(trip.destinationCity),
  ];
  for (const candidate of candidates) {
    const code = candidate ? countryCodeFromName(candidate) : undefined;
    if (code) return code;
  }

  // Development only: report names we could not match, once each, to grow the alias table.
  const country = trip.destinationCountry?.trim();
  if (country && import.meta.env?.DEV && !warned.has(country)) {
    warned.add(country);
    console.warn(`[flags] no country code for "${country}"`);
  }
  return undefined;
}
