import type { Place, PlaceSearchResult } from '../api/trips';

/** The HTTP status of an ApiError (read by shape: this file runs in node tests too). */
function statusOf(err: unknown): number | undefined {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** The `code` of an API error body, e.g. 'PLACE_NOT_FROM_SEARCH'. */
function codeOf(err: unknown): string | undefined {
  const data = (err as { data?: unknown } | null)?.data;
  const code = data && typeof data === 'object' ? (data as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : undefined;
}

/** The bank's search box: texts and pure state helpers (tested in test/place-search.test.ts). */

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 80;

export const SEARCH_TEXTS = {
  label: 'מכירים מקום ספציפי? חפשו, בחרו והוסיפו לבנק',
  placeholder: 'למשל: Trattoria Da Enzo',
  button: 'חיפוש',
  searching: 'מחפשים…',
  clear: 'ניקוי החיפוש',
  tooShort: `כתבו לפחות ${SEARCH_MIN_LENGTH} תווים`,
  tooLong: `עד ${SEARCH_MAX_LENGTH} תווים`,
  noResults: 'לא מצאנו. נסו לכתוב את שם המקום יחד עם העיר',
  dailyLimit: 'מכסת הבקשות היומית נגמרה, נסה שוב מחר',
  rateLimit: 'יותר מדי חיפושים בדקה האחרונה. נסו שוב בעוד דקה',
  network: 'החיפוש נכשל, בדקו את החיבור ונסו שוב',
  add: 'הוסף לבנק',
  adding: 'מוסיף…',
  added: 'נוסף לבנק',
  inBank: 'כבר בבנק',
  showInBank: 'הצג בבנק',
  addFailed: 'ההוספה נכשלה, נסו שוב',
  expired: 'החיפוש ישן מדי. חפשו שוב ואז הוסיפו',
  limit: 'אפשר להוסיף עד 50 מקומות לטיול',
  customTag: 'נוסף על ידך',
  customTagTooltip: 'הוספת את המקום הזה בעצמך דרך החיפוש. רק מזהה המקום נשמר.',
  remove: 'הסרה מהבנק',
  removeConfirm: 'להסיר מהבנק?',
  removeYes: 'הסר',
  removeNo: 'ביטול',
  removeFailed: 'ההסרה נכשלה, נסו שוב',
  removedButScheduled: 'הוסר מהבנק. המקום נשאר בלוז.',
} as const;

/** Why a row cannot be added, in short Hebrew (null when it can). */
export function rowReason(result: PlaceSearchResult): string | null {
  if (result.addable) return null;
  switch (result.status) {
    case 'CLOSED_PERMANENTLY':
      return 'סגור לצמיתות';
    case 'CLOSED_TEMPORARILY':
      return 'סגור זמנית';
    case 'STATUS_UNKNOWN':
      return 'לא ידוע אם פעיל כרגע';
    default:
      return result.reason === 'NO_CATEGORY' ? 'סוג המקום לא מתאים לבנק' : 'לא ניתן להוסיף';
  }
}

/** The query to send, or the Hebrew reason it cannot be sent yet. */
export function checkQuery(raw: string): { ok: true; q: string } | { ok: false; message: string } {
  const q = raw.trim().replace(/\s+/g, ' ');
  if (Array.from(q).length < SEARCH_MIN_LENGTH)
    return { ok: false, message: SEARCH_TEXTS.tooShort };
  if (Array.from(q).length > SEARCH_MAX_LENGTH) return { ok: false, message: SEARCH_TEXTS.tooLong };
  return { ok: true, q };
}

export type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; q: string }
  | { status: 'results'; q: string; results: PlaceSearchResult[] }
  | { status: 'empty'; q: string }
  | { status: 'error'; message: string };

/** The state after an answer. */
export function searchStateFor(q: string, results: PlaceSearchResult[]): SearchState {
  return results.length === 0 ? { status: 'empty', q } : { status: 'results', q, results };
}

/** The Hebrew message for a failed search (401 is handled by the caller: log out). */
export function searchErrorMessage(err: unknown): string {
  if (statusOf(err) === 503) return SEARCH_TEXTS.dailyLimit;
  if (statusOf(err) === 429) return SEARCH_TEXTS.rateLimit;
  return SEARCH_TEXTS.network;
}

/** The Hebrew message for a failed add. */
export function addErrorMessage(err: unknown): string {
  const code = codeOf(err);
  if (code === 'PLACE_NOT_FROM_SEARCH') return SEARCH_TEXTS.expired;
  if (code === 'CUSTOM_PLACES_LIMIT') return SEARCH_TEXTS.limit;
  if (statusOf(err) === 429) return SEARCH_TEXTS.rateLimit;
  if (statusOf(err) === 503) return SEARCH_TEXTS.dailyLimit;
  return SEARCH_TEXTS.addFailed;
}

/** Marks a row as in the bank (after adding it, or when the server said so). */
export function markInBank(state: SearchState, placeId: string): SearchState {
  if (state.status !== 'results') return state;
  return {
    ...state,
    results: state.results.map((row) => (row.placeId === placeId ? { ...row, inBank: true } : row)),
  };
}

/** The bank list with an added place (once), sorted by distance like the bank. */
export function withAddedPlace(places: readonly Place[], place: Place): Place[] {
  if (places.some((existing) => existing.id === place.id)) {
    return places.map((existing) =>
      existing.id === place.id ? { ...existing, custom: true } : existing,
    );
  }
  return [...places, { ...place, custom: true }].sort(
    (a, b) => a.distanceMeters - b.distanceMeters,
  );
}

/** The bank list without a removed custom place. */
export function withoutPlace(places: readonly Place[], placeId: string): Place[] {
  return places.filter((place) => place.id !== placeId);
}

/** How many cards must be shown so the card at `index` is visible (pages of `pageSize`). */
export function shownToReveal(index: number, shown: number, pageSize: number): number {
  return index < shown ? shown : Math.ceil((index + 1) / pageSize) * pageSize;
}
