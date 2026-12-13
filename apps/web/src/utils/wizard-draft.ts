/**
 * The new-trip wizard's draft in sessionStorage (this tab only), so a refresh keeps the
 * choices. Only the dates, flight times, purposes, interests, notes and the last step are
 * kept: nothing about the city or the hotel (no names, addresses, coordinates, place ids or
 * typed text), so Google data never lands in the browser's storage.
 */
import { FLIGHT_TIME_PATTERN } from './flight-times.ts';
import {
  EMPTY_DRAFT,
  NOTES_MAX_LENGTH,
  parseStep,
  type WizardDraft,
  type WizardStep,
} from './trip-wizard.ts';

export const WIZARD_DRAFT_KEY = 'tripPlanner.wizardDraft';
/** Bumped when the stored shape changes: an unknown version is ignored. */
export const WIZARD_DRAFT_VERSION = 1;

export type SavedWizard = { step: WizardStep; draft: WizardDraft };

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_KEYS = 50;

/** The tab's sessionStorage, or null when it is blocked (even reading it can throw). */
export function sessionDraftStorage(): DraftStorage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

/** The stored text: the version, the step and the draft's own fields (and nothing else). */
export function serializeWizard(saved: SavedWizard): string {
  const { draft } = saved;
  return JSON.stringify({
    v: WIZARD_DRAFT_VERSION,
    step: saved.step,
    draft: {
      startDate: draft.startDate,
      endDate: draft.endDate,
      arrivalTime: draft.arrivalTime,
      departureTime: draft.departureTime,
      purposes: draft.purposes,
      interests: draft.interests,
      notes: draft.notes,
    },
  });
}

/** The stored text back to a draft. Broken JSON or an unknown version: null. Bad fields: empty. */
export function parseSavedWizard(raw: string | null): SavedWizard | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { v, step, draft } = data as { v?: unknown; step?: unknown; draft?: unknown };
  if (v !== WIZARD_DRAFT_VERSION) return null;
  const fields = (typeof draft === 'object' && draft !== null ? draft : {}) as Record<
    string,
    unknown
  >;
  return {
    step: parseStep(typeof step === 'number' ? String(step) : null) ?? 1,
    draft: {
      startDate: matching(fields.startDate, ISO_DATE),
      endDate: matching(fields.endDate, ISO_DATE),
      arrivalTime: matching(fields.arrivalTime, FLIGHT_TIME_PATTERN),
      departureTime: matching(fields.departureTime, FLIGHT_TIME_PATTERN),
      purposes: keys(fields.purposes),
      interests: keys(fields.interests),
      notes: typeof fields.notes === 'string' ? fields.notes.slice(0, NOTES_MAX_LENGTH) : '',
    },
  };
}

function matching(value: unknown, pattern: RegExp): string {
  return typeof value === 'string' && pattern.test(value) ? value : '';
}

function keys(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const strings = value.filter((item): item is string => typeof item === 'string' && item !== '');
  return [...new Set(strings)].slice(0, MAX_KEYS);
}

/**
 * Any choice made in the draft. The step alone is not one: a redirect from ?step=4, or
 * "back" from a saved trip, reaches a later step with nothing chosen.
 */
export function hasChoices(draft: WizardDraft): boolean {
  return Object.keys(EMPTY_DRAFT).some((key) => {
    const value = draft[key as keyof WizardDraft];
    return Array.isArray(value) ? value.length > 0 : value.trim() !== '';
  });
}

/** Only the purposes and interests the server still offers. */
export function filterDraft(
  draft: WizardDraft,
  options: { purposes: readonly string[]; interests: readonly string[] },
): WizardDraft {
  const purposes = draft.purposes.filter((key) => options.purposes.includes(key));
  const interests = draft.interests.filter((key) => options.interests.includes(key));
  if (purposes.length === draft.purposes.length && interests.length === draft.interests.length) {
    return draft;
  }
  return { ...draft, purposes, interests };
}

/** The saved draft, or null (none, no choices, broken, an old version, or storage blocked). */
export function loadWizard(storage = sessionDraftStorage()): SavedWizard | null {
  try {
    const saved = parseSavedWizard(storage?.getItem(WIZARD_DRAFT_KEY) ?? null);
    return saved && hasChoices(saved.draft) ? saved : null;
  } catch {
    return null;
  }
}

/** Keeps the draft (one without choices is removed instead). Storage errors are ignored. */
export function saveWizard(saved: SavedWizard, storage = sessionDraftStorage()): void {
  if (!hasChoices(saved.draft)) {
    clearWizard(storage);
    return;
  }
  try {
    storage?.setItem(WIZARD_DRAFT_KEY, serializeWizard(saved));
  } catch {
    // Full or blocked: a refresh just starts over.
  }
}

/** Forgets the draft (after saving the trip, "ביטול", "התחלה מחדש" and logout). */
export function clearWizard(storage = sessionDraftStorage()): void {
  try {
    storage?.removeItem(WIZARD_DRAFT_KEY);
  } catch {
    // Blocked: nothing was stored.
  }
}
