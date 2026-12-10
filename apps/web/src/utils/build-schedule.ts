/**
 * "בנה לי לוז": the button, its confirmation, the "הלוז נבנה" bar (undo / re-roll) and the
 * messages, as pure data and a reducer (no React, no network).
 */
import type { ScheduleEntry } from './schedule.ts';

/** The bar with "בטל" / "הגרל שוב" closes by itself after this long. */
export const BUILD_BAR_MS = 15_000;

export const BUILD_TEXTS = {
  build: 'בנה לי לוז',
  reroll: 'הגרל שוב',
  building: 'בונה לוז…',
  confirmTitle: 'לבנות לוז חדש?',
  confirmText: 'זה יחליף את הלוז הקיים. להמשיך?',
  confirmYes: 'כן, בנה',
  confirmNo: 'ביטול',
  built: 'הלוז נבנה',
  undo: 'בטל',
  undoing: 'מבטל…',
  undone: 'הלוז הקודם הוחזר',
  closeBar: 'סגירת ההודעה',
  skipped: 'לא היו מספיק מקומות לכל החריצים, אז חלק מהשעות נשארו פנויות.',
  emptyHint: 'או לחצו "בנה לי לוז" ונבנה לכם לוז מלא מהבנק.',
  autoBuilt: 'בנינו לך לוז התחלתי. אפשר לערוך, להגריל שוב או לבטל.',
  unknownHours: 'לא בדקנו שעות פתיחה לכל המקומות. כדאי לבדוק בכרטיס המקום לפני שיוצאים.',
} as const;

export type BuildErrorKind =
  | 'not_enough'
  | 'daily_limit'
  | 'rate_limit'
  | 'conflict'
  | 'no_location'
  | 'network'
  | 'save_failed'
  | 'generic';

export const BUILD_ERROR_TEXT: Record<BuildErrorKind, string> = {
  not_enough: 'אין מספיק מקומות בבנק כדי לבנות לוז. נסו רדיוס גדול יותר או הוסיפו מקומות.',
  daily_limit: 'מכסת הבקשות היומית נגמרה, נסו שוב מחר',
  rate_limit: 'יותר מדי ניסיונות בדקה האחרונה. נסו שוב בעוד דקה',
  conflict: 'הלוז השתנה ממקום אחר וטענו את הגרסה העדכנית. נסו שוב.',
  no_location: 'לטיול הזה אין עדיין מיקום מלון, אז אי אפשר לבנות לוז',
  network: 'אין חיבור לשרת. בדקו את החיבור ונסו שוב',
  save_failed: 'הלוז נבנה אבל לא נשמר. בדקו את החיבור, ננסה לשמור שוב',
  generic: 'משהו השתבש, נסו שוב',
};

/** Which message an error from the generate request (or the save) gets. Read by shape:
 * this file runs in node tests too (no ApiError import). */
export function buildErrorKind(err: unknown): BuildErrorKind {
  const status = (err as { status?: unknown } | null)?.status;
  if (typeof status === 'number') {
    const data = (err as { data?: unknown }).data;
    const code =
      data && typeof data === 'object' && 'code' in data
        ? (data as { code: unknown }).code
        : undefined;
    const message = String((err as { message?: unknown }).message ?? '');
    if (status === 422 && code === 'NOT_ENOUGH_PLACES') return 'not_enough';
    if (status === 503) return 'daily_limit';
    if (status === 429) return 'rate_limit';
    if (status === 409) return 'conflict';
    if (status === 400 && /coordinates/i.test(message)) return 'no_location';
    return 'generic';
  }
  // fetch() rejects with a TypeError when the network is down.
  if (err instanceof TypeError) return 'network';
  return 'generic';
}

/** The server's numbers about a build. */
export type BuildStats = {
  filled: number;
  borrowed: number;
  skipped: number;
  droppedForLimit: number;
  hoursChecked: boolean;
  placesWithHours: number;
  closedSkips: number;
  /** Placed items whose opening hours were not checked (missing from an older server). */
  unknownHours?: number;
  candidates: number;
};

/** The honest lines after a build: empty slots, unchecked opening hours (null: none). */
export function statsMessage(stats: BuildStats): string | null {
  const lines: string[] = [];
  if (stats.skipped > 0) lines.push(BUILD_TEXTS.skipped);
  if ((stats.unknownHours ?? 0) > 0) lines.push(BUILD_TEXTS.unknownHours);
  return lines.length > 0 ? lines.join(' ') : null;
}

/** The current schedule's places (a re-roll avoids them). */
export function schedulePlaceIds(items: readonly ScheduleEntry[]): string[] {
  return [...new Set(items.flatMap((item) => (item.kind === 'place' ? [item.placeId] : [])))];
}

export type BuildBar = {
  /** The schedule before the first build: "בטל" brings it back (also after re-rolls). */
  previous: ScheduleEntry[];
  /** The provider's edit counter right after the build: another value = the user edited. */
  editSeq: number;
  seed: number;
};

export type BuildState = {
  phase: 'idle' | 'confirming' | 'building' | 'undoing';
  bar: BuildBar | null;
  /** A build happened in this visit: the button reads "הגרל שוב". */
  built: boolean;
  message: { kind: 'info' | 'error'; text: string } | null;
};

export const initialBuildState: BuildState = {
  phase: 'idle',
  bar: null,
  built: false,
  message: null,
};

export type BuildEvent =
  /** The button (or "הגרל שוב" in the bar). */
  | { type: 'CLICK'; hasItems: boolean }
  | { type: 'CONFIRM' }
  | { type: 'CANCEL' }
  | { type: 'BUILT'; previous: ScheduleEntry[]; editSeq: number; seed: number; info: string | null }
  | { type: 'BUILD_FAILED'; kind: BuildErrorKind }
  /** The automatic first build did not apply (failed, or not needed anymore): no message. */
  | { type: 'AUTO_FAILED' }
  | { type: 'UNDO' }
  | { type: 'UNDONE' }
  | { type: 'UNDO_FAILED'; kind: BuildErrorKind }
  /** The bar's time is up, or it was closed. */
  | { type: 'HIDE_BAR' }
  /** The schedule's edit counter changed. */
  | { type: 'EDITED'; editSeq: number }
  | { type: 'DISMISS_MESSAGE' };

/** What the component should do after a step. */
export type BuildEffect = 'GENERATE' | 'RESTORE' | null;

export function buildStep(
  state: BuildState,
  event: BuildEvent,
): { state: BuildState; effect: BuildEffect } {
  const busy = state.phase === 'building' || state.phase === 'undoing';
  switch (event.type) {
    case 'CLICK':
      if (busy || state.phase === 'confirming') return { state, effect: null };
      // While the bar is open a re-roll replaces without asking again.
      if (event.hasItems && !state.bar) {
        return { state: { ...state, phase: 'confirming', message: null }, effect: null };
      }
      return { state: { ...state, phase: 'building', message: null }, effect: 'GENERATE' };
    case 'CONFIRM':
      if (state.phase !== 'confirming') return { state, effect: null };
      return { state: { ...state, phase: 'building' }, effect: 'GENERATE' };
    case 'CANCEL':
      if (state.phase !== 'confirming') return { state, effect: null };
      return { state: { ...state, phase: 'idle' }, effect: null };
    case 'BUILT':
      return {
        state: {
          phase: 'idle',
          built: true,
          // A re-roll keeps the first "previous": undo returns to the user's own schedule.
          bar: {
            previous: state.bar ? state.bar.previous : event.previous,
            editSeq: event.editSeq,
            seed: event.seed,
          },
          message: event.info ? { kind: 'info', text: event.info } : null,
        },
        effect: null,
      };
    case 'BUILD_FAILED':
      return {
        state: {
          ...state,
          phase: 'idle',
          // After a conflict the schedule is the server's: nothing to undo to.
          bar: event.kind === 'conflict' ? null : state.bar,
          message: { kind: 'error', text: BUILD_ERROR_TEXT[event.kind] },
        },
        effect: null,
      };
    case 'AUTO_FAILED':
      return { state: { ...state, phase: 'idle' }, effect: null };
    case 'UNDO':
      if (busy || !state.bar) return { state, effect: null };
      return { state: { ...state, phase: 'undoing', message: null }, effect: 'RESTORE' };
    case 'UNDONE':
      return {
        state: {
          ...state,
          phase: 'idle',
          bar: null,
          message: { kind: 'info', text: BUILD_TEXTS.undone },
        },
        effect: null,
      };
    case 'UNDO_FAILED':
      return {
        state: {
          ...state,
          phase: 'idle',
          bar: event.kind === 'conflict' ? null : state.bar,
          message: { kind: 'error', text: BUILD_ERROR_TEXT[event.kind] },
        },
        effect: null,
      };
    case 'HIDE_BAR':
      if (busy) return { state, effect: null };
      return { state: { ...state, bar: null }, effect: null };
    case 'EDITED':
      if (busy || !state.bar || event.editSeq === state.bar.editSeq) return { state, effect: null };
      return { state: { ...state, bar: null }, effect: null };
    case 'DISMISS_MESSAGE':
      return { state: { ...state, message: null }, effect: null };
  }
}

/** The main button's text. */
export function buildButtonLabel(state: BuildState): string {
  if (state.phase === 'building') return BUILD_TEXTS.building;
  return state.built ? BUILD_TEXTS.reroll : BUILD_TEXTS.build;
}

/** The server builds only from at least this many usable bank places (MIN_USABLE_PLACES). */
export const MIN_PLACES_TO_BUILD = 3;

/** Bank places the generator can use (a name and coordinates), as the server counts them. */
export function usablePlaceCount(
  places: readonly { nameUnavailable?: boolean; lat: number; lng: number }[],
): number {
  return places.filter(
    (place) => !place.nameUnavailable && Number.isFinite(place.lat) && Number.isFinite(place.lng),
  ).length;
}

export type AutoBuildInput = {
  /** The trip was just created (the one-time flag from the new-trip form). */
  justCreated: boolean;
  /** The automatic build was already decided on this page load (built or skipped). */
  alreadyDecided: boolean;
  scheduleStatus: 'loading' | 'ready' | 'error';
  itemCount: number;
  /** The user edited the schedule or used the build button (see userHasActed). */
  userActed: boolean;
  /** The bank's FIRST load: usable places, 'failed', or null while it is still loading. */
  bank: number | 'failed' | null;
};

/**
 * The automatic first schedule of a new trip. 'wait': not yet known; 'skip': never on this
 * page load; 'build': send the build request now.
 *
 * Order matters for cost: 'build' only comes AFTER the bank's first load succeeded. The
 * build then reads the server's warm search cache (same radius and limit, stored plan only):
 * no extra Google request and no LLM call. While the bank is loading the answer is 'wait'.
 */
export function autoBuildDecision(input: AutoBuildInput): 'wait' | 'skip' | 'build' {
  if (!input.justCreated || input.alreadyDecided) return 'skip';
  if (input.scheduleStatus === 'error') return 'skip';
  if (input.scheduleStatus === 'loading') return 'wait';
  // Never over a schedule that has anything in it, or after the user did something.
  if (input.itemCount > 0 || input.userActed) return 'skip';
  if (input.bank === null) return 'wait';
  if (input.bank === 'failed' || input.bank < MIN_PLACES_TO_BUILD) return 'skip';
  return 'build';
}

/** The user already did something: an edit, or the build button (or its bar). */
export function userHasActed(state: BuildState, editSeq: number): boolean {
  return editSeq > 0 || state.phase !== 'idle' || state.built || state.message !== null;
}

/**
 * Right before applying the automatic build: the schedule is still empty and the user has
 * not edited it while the request ran. Otherwise the result is dropped (never overwrites).
 */
export function canApplyAutoBuild(input: {
  itemCount: number;
  editSeqAtStart: number;
  editSeq: number;
}): boolean {
  return input.itemCount === 0 && input.editSeq === input.editSeqAtStart;
}

/** The trip page's location state right after the new-trip form created the trip. */
export const JUST_CREATED_STATE = { justCreated: true } as const;

/** The one-time "just created" flag in the location state (anything else: false). */
export function isJustCreated(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as { justCreated?: unknown }).justCreated === true
  );
}
