/**
 * What the card's schedule button shows. A place is in the schedule at most once
 * (addItem refuses duplicates), so "remove" always names a single day.
 */
export type ScheduleButtonState =
  /** Already in the schedule: a black "הסר מהלוז". */
  | { kind: 'remove'; dayIndex: number }
  /** A one-day trip: a green "הוסף ליום" that adds straight to day 1. */
  | { kind: 'add-direct' }
  /** A green "הוסף ליום" that opens the day menu (disabled until the schedule is ready). */
  | { kind: 'add-menu'; disabled: boolean };

export const SCHEDULE_BUTTON_TEXTS = {
  add: 'הוסף ליום',
  remove: 'הסר מהלוז',
  addLabel: (name: string) => `הוסף את ${name} ללוז`,
  addMenuLabel: (name: string) => `הוסף את ${name} ליום בלוז`,
  removeLabel: (name: string, dayIndex: number) => `הסר את ${name} מהלוז (יום ${dayIndex + 1})`,
} as const;

export function scheduleButtonState(
  dayIndex: number | undefined,
  status: 'loading' | 'ready' | 'error',
  dayCount: number,
): ScheduleButtonState {
  if (dayIndex !== undefined) return { kind: 'remove', dayIndex };
  const ready = status === 'ready' && dayCount > 0;
  if (ready && dayCount === 1) return { kind: 'add-direct' };
  return { kind: 'add-menu', disabled: !ready };
}

/* ---------- "הסר מהלוז" confirmation ---------- */

/** The confirmation closes by itself after this long. */
export const REMOVE_CONFIRM_MS = 5000;

export const REMOVE_CONFIRM_TEXTS = {
  question: 'להסיר מהלוז?',
  yes: 'כן, הסר',
  no: 'ביטול',
} as const;

/**
 * The one open confirmation (null when none). `owner` is the button instance (a card or
 * the details window), so only one place in the whole page asks at a time.
 */
export type RemoveConfirmState = { owner: string; placeId: string; openedAt: number } | null;

/** escape / button: the user said no (focus goes back); outside / blur: they moved on. */
export type CancelReason = 'escape' | 'button' | 'outside' | 'blur';

export type RemoveConfirmEvent =
  | { type: 'open'; owner: string; placeId: string; now: number }
  | { type: 'confirm'; owner: string }
  | { type: 'cancel'; owner: string; reason: CancelReason }
  | { type: 'tick'; now: number };

export type RemoveConfirmResult = {
  state: RemoveConfirmState;
  /** The place to remove from the schedule now (only after "כן, הסר"). */
  remove?: string;
  /** Whether focus should return to the "הסר מהלוז" button. */
  restoreFocus?: boolean;
  /** The confirmation timed out. */
  timedOut?: boolean;
};

/** One step of the confirmation. Events from a button that is not the open one do nothing. */
export function removeConfirmStep(
  state: RemoveConfirmState,
  event: RemoveConfirmEvent,
): RemoveConfirmResult {
  switch (event.type) {
    case 'open':
      // A new question replaces any other open one.
      return { state: { owner: event.owner, placeId: event.placeId, openedAt: event.now } };
    case 'confirm':
      if (!state || state.owner !== event.owner) return { state };
      return { state: null, remove: state.placeId };
    case 'cancel':
      if (!state || state.owner !== event.owner) return { state };
      return { state: null, restoreFocus: event.reason === 'escape' || event.reason === 'button' };
    case 'tick':
      if (!state || event.now - state.openedAt < REMOVE_CONFIRM_MS) return { state };
      return { state: null, timedOut: true, restoreFocus: true };
  }
}
