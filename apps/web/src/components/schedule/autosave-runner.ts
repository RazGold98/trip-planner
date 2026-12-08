import {
  AUTOSAVE_DEBOUNCE_MS,
  autosave,
  type AutosaveEvent,
  type AutosaveState,
  initialAutosave,
} from '../../utils/autosave';

import type { SaveOutcome } from './schedule-context';

export type { SaveOutcome };

/**
 * Runs the pure autosave machine: owns the debounce timer and sends one save at a time.
 * `send` saves the latest local state and says how it went (it applies the answer itself).
 */
export class AutosaveRunner {
  private state: AutosaveState = initialAutosave;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly send: () => Promise<SaveOutcome>,
    private readonly onState: (state: AutosaveState, event: AutosaveEvent['type']) => void,
  ) {}

  change() {
    this.dispatch({ type: 'CHANGE' });
  }

  /** Save now (page hidden, leaving the page, retry). */
  flush() {
    this.dispatch({ type: 'FLUSH' });
  }

  get pending(): boolean {
    return this.state.dirty || this.state.inFlight;
  }

  /** The last save failed (the changes are still waiting). */
  get failed(): boolean {
    return this.state.failed;
  }

  dispose() {
    clearTimeout(this.timer);
  }

  private dispatch(event: AutosaveEvent) {
    const { state, effects } = autosave(this.state, event);
    this.state = state;
    this.onState(state, event.type);
    for (const effect of effects) {
      if (effect === 'START_DEBOUNCE') {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.flush(), AUTOSAVE_DEBOUNCE_MS);
      } else if (effect === 'SAVE') {
        clearTimeout(this.timer);
        this.send().then(
          (outcome) =>
            this.dispatch({
              type:
                outcome === 'ok'
                  ? 'SAVE_OK'
                  : outcome === 'conflict'
                    ? 'SAVE_CONFLICT'
                    : 'SAVE_ERROR',
            }),
          () => this.dispatch({ type: 'SAVE_ERROR' }),
        );
      }
      // RELOAD: `send` already applied the server's schedule from the 409 answer.
    }
  }
}
