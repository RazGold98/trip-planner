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
  candidates: number;
};

/** The honest line after a build (null when everything was filled). */
export function statsMessage(stats: BuildStats): string | null {
  return stats.skipped > 0 ? BUILD_TEXTS.skipped : null;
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
