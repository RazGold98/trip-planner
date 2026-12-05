/**
 * Autosave as a pure state machine: debounced, never two saves at once (the latest
 * change is queued), unsent changes kept after a failure, a conflict reloads.
 * The caller runs the effects (start the debounce timer, send the save, reload).
 */

export const AUTOSAVE_DEBOUNCE_MS = 700;

export type AutosaveState = {
  /** Local changes not sent yet. */
  dirty: boolean;
  /** A save request is running. */
  inFlight: boolean;
  /** The last save failed (changes are still dirty). */
  failed: boolean;
};

export type AutosaveEvent =
  | { type: 'CHANGE' }
  /** The debounce timer fired, or an explicit flush (page hidden, leaving, retry). */
  | { type: 'FLUSH' }
  | { type: 'SAVE_OK' }
  | { type: 'SAVE_CONFLICT' }
  | { type: 'SAVE_ERROR' };

export type AutosaveEffect = 'START_DEBOUNCE' | 'SAVE' | 'RELOAD';

export const initialAutosave: AutosaveState = { dirty: false, inFlight: false, failed: false };

export function autosave(
  state: AutosaveState,
  event: AutosaveEvent,
): { state: AutosaveState; effects: AutosaveEffect[] } {
  switch (event.type) {
    case 'CHANGE':
      // While a save runs, the change waits (dirty) and goes out after it.
      return {
        state: { ...state, dirty: true },
        effects: state.inFlight ? [] : ['START_DEBOUNCE'],
      };
    case 'FLUSH':
      if (state.inFlight || !state.dirty) return { state, effects: [] };
      return { state: { dirty: false, inFlight: true, failed: false }, effects: ['SAVE'] };
    case 'SAVE_OK':
      if (state.dirty) {
        // Changes made during the save: send them now (the latest state).
        return { state: { dirty: false, inFlight: true, failed: false }, effects: ['SAVE'] };
      }
      return { state: { dirty: false, inFlight: false, failed: false }, effects: [] };
    case 'SAVE_CONFLICT':
      // The server has a newer plan: take it (local unsent changes are dropped).
      return { state: { dirty: false, inFlight: false, failed: false }, effects: ['RELOAD'] };
    case 'SAVE_ERROR':
      return { state: { dirty: true, inFlight: false, failed: true }, effects: [] };
  }
}
