import type { CanonicalDestination } from '../api/destinations';

/** Texts of the destination field (Hebrew UI). */
export const DESTINATION_TEXTS = {
  label: 'עיר יעד',
  tooltip: 'התחילו להקליד ובחרו עיר מהרשימה',
  tooltipButton: 'איך בוחרים עיר',
  listLabel: 'ערים מוצעות',
  searching: 'מחפש…',
  empty: 'לא נמצאו ערים. נסו לכתוב אחרת',
  loadingDetails: 'טוען את פרטי העיר…',
  picked: 'נבחר:',
  pickRequired: 'יש לבחור עיר מהרשימה',
  countryLabel: 'מדינה',
  countryRequired: 'יש למלא מדינה',
  fallbackNote: 'חיפוש הערים לא זמין כרגע. אפשר להקליד עיר ומדינה, אבל השם לא יאומת.',
  busy: 'יותר מדי חיפושים ברגע. נסו שוב בעוד רגע.',
  detailsFailed: 'לא הצלחנו לטעון את העיר. נסו לבחור שוב.',
  hotelCleared: 'המלון נוקה כי עיר היעד השתנתה. בחרו מלון מחדש.',
} as const;

/** Autocomplete starts at this many characters (the API allows 2..80). */
export const DESTINATION_MIN_CHARS = 2;
export const DESTINATION_MAX_CHARS = 80;
export const DESTINATION_DEBOUNCE_MS = 300;

/**
 * A failure that means the city search is unavailable (daily cap, Google or network down):
 * the form then accepts a typed city. Read by shape (status), like the other form helpers.
 * 429 (too many searches this minute) is temporary: not a reason to skip the check.
 */
export function isSearchUnavailable(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return true;
  const status = (err as { status?: unknown }).status;
  if (typeof status !== 'number') return true; // network error (fetch threw)
  return status === 0 || status === 502 || status === 503 || status === 504;
}

/** The destination as the trip stores it (old trips: city and country only). */
export type StoredDestination = {
  destinationCity: string;
  destinationCountry: string;
  destinationPlaceId?: string;
};

/** The destination part of a trip body. */
export type DestinationBody = {
  destinationCity: string;
  destinationCountry: string;
  destinationPlaceId?: string;
  destinationCityHe?: string;
  destinationCityEn?: string;
  destinationCountryHe?: string;
  destinationCountryEn?: string;
  destinationCountryCode?: string;
  destinationLat?: number;
  destinationLng?: number;
};

export type DestinationInput = {
  /** The text in the city input. */
  text: string;
  /** The country input (shown only when the search is unavailable). */
  country: string;
  /** The city picked from the list (null when the text was typed or edited). */
  picked: CanonicalDestination | null;
  /** The search is unavailable: a typed city is accepted. */
  fallback: boolean;
  /** Edit form: the trip's stored destination. */
  initial?: StoredDestination;
};

export type DestinationCheck =
  | { ok: true; mode: 'picked' | 'free'; body: DestinationBody }
  /** Edit form, destination untouched: send nothing, so the stored fields stay as they are. */
  | { ok: true; mode: 'unchanged' }
  | { ok: false; message: string };

const same = (a: string, b: string) =>
  a.trim().replace(/\s+/g, ' ') === b.trim().replace(/\s+/g, ' ');

/** The canonical fields of a picked city; city/country from its Hebrew names. */
export function pickedBody(picked: CanonicalDestination): DestinationBody {
  return {
    destinationCity: picked.cityHe,
    destinationCountry: picked.countryHe,
    destinationPlaceId: picked.placeId,
    destinationCityHe: picked.cityHe,
    destinationCountryHe: picked.countryHe,
    ...(picked.cityEn ? { destinationCityEn: picked.cityEn } : {}),
    ...(picked.countryEn ? { destinationCountryEn: picked.countryEn } : {}),
    ...(picked.countryCode ? { destinationCountryCode: picked.countryCode } : {}),
    destinationLat: picked.lat,
    destinationLng: picked.lng,
  };
}

/**
 * The form's destination rule: a city picked from the list; or, when editing, the
 * stored destination left as it was (old free-text trips keep working); or, only when
 * the search is unavailable, a typed city and country (not verified).
 */
export function checkDestination(input: DestinationInput): DestinationCheck {
  if (input.picked) return { ok: true, mode: 'picked', body: pickedBody(input.picked) };

  const text = input.text.trim();
  if (input.initial && same(text, input.initial.destinationCity)) {
    return { ok: true, mode: 'unchanged' };
  }
  if (input.fallback && text) {
    const country = input.country.trim();
    if (!country) return { ok: false, message: DESTINATION_TEXTS.countryRequired };
    return {
      ok: true,
      mode: 'free',
      body: { destinationCity: text.slice(0, 100), destinationCountry: country.slice(0, 100) },
    };
  }
  return { ok: false, message: DESTINATION_TEXTS.pickRequired };
}

/** The input text accepted for a search: trimmed, single spaces, 2..80 characters; else null. */
export function searchInput(text: string): string | null {
  const input = text.trim().replace(/\s+/g, ' ');
  return input.length >= DESTINATION_MIN_CHARS && input.length <= DESTINATION_MAX_CHARS
    ? input
    : null;
}

/** The name shown for a trip's destination: the canonical Hebrew names when stored. */
export function destinationTitle(trip: {
  destinationCity: string;
  destinationCountry: string;
  destinationCityHe?: string;
  destinationCountryHe?: string;
}): { city: string; country: string } {
  return {
    city: trip.destinationCityHe || trip.destinationCity,
    country: trip.destinationCountryHe || trip.destinationCountry,
  };
}

/**
 * Where the hotel search looks: the picked city's center; or, with the edit form's
 * destination untouched, the stored center (gone after 25 days). Null otherwise (old
 * trips, a typed city while the city search is unavailable, the city text being edited):
 * the hotel search then suggests hotels from anywhere, as before.
 */
export function hotelSearchCenter(input: {
  picked: CanonicalDestination | null;
  unchanged: boolean;
  stored?: { destinationLat?: number; destinationLng?: number };
}): { lat: number; lng: number } | null {
  if (input.picked) return { lat: input.picked.lat, lng: input.picked.lng };
  const lat = input.stored?.destinationLat;
  const lng = input.stored?.destinationLng;
  if (input.unchanged && typeof lat === 'number' && typeof lng === 'number') return { lat, lng };
  return null;
}

/**
 * A newly picked city is a different destination than the one before it. Unknown before
 * (a new form, or an old trip without a place id): not a change, so nothing is cleared.
 */
export function isDestinationChange(previousPlaceId: string | undefined, nextPlaceId: string) {
  return previousPlaceId !== undefined && previousPlaceId !== nextPlaceId;
}
