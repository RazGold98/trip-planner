/**
 * A sideways swipe on the phone's schedule changes the day. Pure: no React, no DOM.
 */

/** The finger must move at least this far sideways (px). */
export const SWIPE_MIN_DISTANCE = 60;

/** And clearly more sideways than up or down (vertical scroll always wins). */
const SIDEWAYS_RATIO = 1.5;

/**
 * The day step for a finished touch that moved dx, dy pixels: +1 (next day), -1 (the
 * day before) or 0 (not a swipe). RTL: a swipe toward the left goes to the next day.
 */
export function swipeDayStep(dx: number, dy: number): -1 | 0 | 1 {
  const sideways = Math.abs(dx);
  if (sideways < SWIPE_MIN_DISTANCE || sideways < Math.abs(dy) * SIDEWAYS_RATIO) return 0;
  return dx < 0 ? 1 : -1;
}
