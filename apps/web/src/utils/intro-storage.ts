/** localStorage key: the user ticked "אל תציגו שוב" in the trip intro. */
export const INTRO_SEEN_KEY = 'tripPlanner.introSeen';

/** true when the intro should be skipped. Storage can be blocked (private mode): then false. */
export function hasSeenIntro(): boolean {
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Remembers (or forgets) the choice. Failures are ignored: the intro just shows again. */
export function setIntroSeen(seen: boolean): void {
  try {
    if (seen) window.localStorage.setItem(INTRO_SEEN_KEY, 'true');
    else window.localStorage.removeItem(INTRO_SEEN_KEY);
  } catch {
    // Storage unavailable: nothing to remember.
  }
}
