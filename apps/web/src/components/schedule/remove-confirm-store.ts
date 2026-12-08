import { useSyncExternalStore } from 'react';
import {
  removeConfirmStep,
  type RemoveConfirmEvent,
  type RemoveConfirmResult,
  type RemoveConfirmState,
} from '../../utils/schedule-button';

/**
 * The page's single "להסיר מהלוז?" question, shared by every ScheduleButton (cards and
 * the details window), so opening one closes any other.
 */
let current: RemoveConfirmState = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function dispatchRemoveConfirm(event: RemoveConfirmEvent): RemoveConfirmResult {
  const result = removeConfirmStep(current, event);
  if (result.state !== current) {
    current = result.state;
    for (const listener of listeners) listener();
  }
  return result;
}

export function useRemoveConfirm(): RemoveConfirmState {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
