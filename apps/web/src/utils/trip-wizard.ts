/**
 * The new-trip wizard's pure logic (no React, no network): the steps, what each step
 * needs, which step a ?step= address may open, the dates check and the trip length.
 */
import { checkFlightTimes, FLIGHT_TIME_PATTERN } from './flight-times.ts';
import { tripDays } from './trip-days.ts';

export const WIZARD_STEP_COUNT = 5;
export type WizardStep = 1 | 2 | 3 | 4 | 5;

/** Purposes that answer "עם מי נוסעים?" (one is required, the rest stay optional). */
export const WHO_PURPOSES = ['couples_getaway', 'family', 'friends', 'solo'] as const;

export const WIZARD_TEXTS = {
  progress: (step: number) => `${step} מתוך ${WIZARD_STEP_COUNT}`,
  back: 'חזרה',
  next: 'המשך',
  skip: 'דלג',
  cancel: 'ביטול',
  stepPrefix: 'שלב ',
  questions: {
    1: 'לאן טסים?',
    2: 'מתי נוסעים?',
    3: 'עם מי נוסעים?',
    4: (city: string) => (city ? `איך תרצו לגלות את ${city}?` : 'איך תרצו לגלות את היעד?'),
    5: 'איפה ישנים?',
  },
  destinationHint: 'חפשו עיר ובחרו אותה מהרשימה',
  datesLegend: 'תאריכי הטיול',
  start: 'יציאה',
  end: 'חזרה',
  startRequired: 'בחרו תאריך יציאה',
  endRequired: 'בחרו תאריך חזרה',
  endBeforeStart: 'תאריך החזרה לא יכול להיות לפני תאריך היציאה',
  flightsToggle: 'זמני טיסה',
  optional: '(לא חובה)',
  flightsHint: 'עוזר לנו לבנות לוז שמתחשב בטיסות',
  arrival: 'נחיתה',
  departure: 'טיסה חזרה',
  cityPlaceholder: 'לדוגמה: רומא',
  placeholder: 'השלב הזה עוד בבנייה.',
} as const;

/** What the steps check. Serializable (stage 4 keeps it in sessionStorage, without Google data). */
export type WizardDraft = {
  startDate: string;
  endDate: string;
  arrivalTime: string;
  departureTime: string;
  purposes: string[];
  interests: string[];
  notes: string;
};

export const EMPTY_DRAFT: WizardDraft = {
  startDate: '',
  endDate: '',
  arrivalTime: '',
  departureTime: '',
  purposes: [],
  interests: [],
  notes: '',
};

/** The required-data view of the wizard: the draft plus whether a city and hotel are set. */
export type WizardProgress = {
  draft: WizardDraft;
  /** A city picked from the list, or typed with its country while the search is down. */
  hasDestination: boolean;
  hasHotel: boolean;
};

/** "?step=3" → 3. Anything else (missing, "abc", "0", "9", "2.5") → null. */
export function parseStep(value: string | null | undefined): WizardStep | null {
  if (!value || !/^[1-9]$/.test(value)) return null;
  const step = Number(value);
  return step >= 1 && step <= WIZARD_STEP_COUNT ? (step as WizardStep) : null;
}

export type DatesCheck =
  | { ok: true }
  | {
      ok: false;
      field: 'startDate' | 'endDate' | 'arrivalTime' | 'departureTime';
      message: string;
    };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Step 2: both dates, the end not before the start, and the optional flight times. */
export function checkDates(draft: WizardDraft): DatesCheck {
  if (!ISO_DATE.test(draft.startDate)) {
    return { ok: false, field: 'startDate', message: WIZARD_TEXTS.startRequired };
  }
  if (!ISO_DATE.test(draft.endDate)) {
    return { ok: false, field: 'endDate', message: WIZARD_TEXTS.endRequired };
  }
  if (draft.endDate < draft.startDate) {
    return { ok: false, field: 'endDate', message: WIZARD_TEXTS.endBeforeStart };
  }
  const times = checkFlightTimes(
    draft.arrivalTime,
    draft.departureTime,
    draft.startDate,
    draft.endDate,
  );
  if (!times.ok) {
    // A bad time format can be either field; the same-day order is about the flight home.
    const arrival = draft.arrivalTime.trim();
    const field = arrival && !FLIGHT_TIME_PATTERN.test(arrival) ? 'arrivalTime' : 'departureTime';
    return { ok: false, field, message: times.message };
  }
  return { ok: true };
}

/** Days in the trip, the arrival and the return day included (as in the schedule); null if unknown. */
export function tripLength(startDate: string, endDate: string): number | null {
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate) || endDate < startDate) return null;
  const days = tripDays(startDate, endDate).length;
  return days > 0 ? days : null;
}

/** "יום אחד", "יומיים", "7 ימים". */
export function tripLengthText(days: number): string {
  if (days === 1) return 'יום אחד';
  if (days === 2) return 'יומיים';
  return `${days} ימים`;
}

/** Whether step `step` has everything it requires (optional steps are always complete). */
export function isStepComplete(step: WizardStep, progress: WizardProgress): boolean {
  switch (step) {
    case 1:
      return progress.hasDestination;
    case 2:
      return checkDates(progress.draft).ok;
    case 3:
      return progress.draft.purposes.some((key) =>
        (WHO_PURPOSES as readonly string[]).includes(key),
      );
    case 4:
      return true;
    case 5:
      return progress.hasHotel;
  }
}

/**
 * The step to show for a requested step: the requested one when every earlier step is
 * complete, else the first earlier step that is not. An invalid request opens step 1.
 */
export function resolveStep(requested: WizardStep | null, progress: WizardProgress): WizardStep {
  const target = requested ?? 1;
  for (let step = 1; step < target; step += 1) {
    if (!isStepComplete(step as WizardStep, progress)) return step as WizardStep;
  }
  return target;
}

/**
 * Where "המשך" (or picking the city on step 1) goes from step `from`.
 * - Normally the next step, as a new history entry.
 * - After a redirect back to a missing step (e.g. a refresh that lost the city), to the
 *   step the user was on (`resumeStep`), REPLACING the entry: the history stays as it was.
 * Never past a step that is still missing data.
 */
export function advanceTarget(
  from: WizardStep,
  resumeStep: WizardStep | null,
  progress: WizardProgress,
): { step: WizardStep; replace: boolean } {
  if (resumeStep && resumeStep > from) {
    return { step: resolveStep(resumeStep, progress), replace: true };
  }
  const next = Math.min(from + 1, WIZARD_STEP_COUNT) as WizardStep;
  return { step: resolveStep(next, progress), replace: false };
}

/** The history state of a step that "המשך" pushed: which step it was pushed from. */
export type WizardHistoryState = { wizardStep: WizardStep; from: WizardStep };

/** This history entry is `step`, pushed by "המשך" from the step right before it. */
export function cameFromPreviousStep(state: unknown, step: WizardStep): boolean {
  if (typeof state !== 'object' || state === null) return false;
  const { wizardStep, from } = state as { wizardStep?: unknown; from?: unknown };
  return wizardStep === step && from === step - 1;
}

/**
 * The wizard's "חזרה": the same as the browser's back when the previous history entry is
 * the previous step (this entry was pushed by "המשך"); otherwise (opened by address,
 * reloaded) it replaces this entry with the previous step, so no loop builds up. Step 1
 * leaves the wizard.
 */
export function backAction(
  step: WizardStep,
  historyState: unknown,
): { kind: 'pop' } | { kind: 'replace'; step: WizardStep } | { kind: 'exit' } {
  if (step === 1) return { kind: 'exit' };
  if (cameFromPreviousStep(historyState, step)) return { kind: 'pop' };
  return { kind: 'replace', step: (step - 1) as WizardStep };
}
