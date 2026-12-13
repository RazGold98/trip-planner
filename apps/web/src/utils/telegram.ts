/**
 * "הטיול מוכן" and the Telegram link dialog as pure functions: the button's state, the
 * status polling state machine, and the messages for send errors.
 */

export const POLL_INTERVAL_MS = 3000;
/** The link token lives 10 minutes; polling stops then. */
export const POLL_WINDOW_MS = 10 * 60 * 1000;

/** soon: the bot is off ("בקרוב"); loading: status not known yet. */
export type ReadyButtonState = 'loading' | 'soon' | 'ready' | 'sending';

export function readyButtonState(input: {
  /** undefined while the status is loading. */
  enabled: boolean | undefined;
  sending: boolean;
}): ReadyButtonState {
  if (input.enabled === undefined) return 'loading';
  if (!input.enabled) return 'soon';
  return input.sending ? 'sending' : 'ready';
}

/**
 * The link dialog:
 *  - waiting: polling the status (from when the dialog opens).
 *  - opening: getting a link token (still polling).
 *  - linked: done; the page goes on to send.
 *  - timeout: 10 minutes passed without a link (polling stopped).
 *  - error: the link token could not be created.
 */
export type LinkPhase = 'waiting' | 'opening' | 'linked' | 'timeout' | 'error';

export type LinkState = {
  phase: LinkPhase;
  /** When the current 10 minute window started. */
  startedAt: number;
  /** The tab is hidden: polling pauses. */
  hidden: boolean;
  /** The last t.me link, shown as a fallback when the new tab did not open. */
  url?: string;
};

export type LinkEvent =
  | { type: 'OPEN_BOT' }
  | { type: 'TOKEN_OK'; url: string; now: number }
  | { type: 'TOKEN_FAILED' }
  | { type: 'STATUS'; linked: boolean; now: number }
  | { type: 'TICK'; now: number }
  | { type: 'VISIBILITY'; hidden: boolean };

export function initialLinkState(now: number, hidden = false): LinkState {
  return { phase: 'waiting', startedAt: now, hidden };
}

const expired = (state: LinkState, now: number) => now - state.startedAt >= POLL_WINDOW_MS;

export function linkReducer(state: LinkState, event: LinkEvent): LinkState {
  if (state.phase === 'linked') return state;
  switch (event.type) {
    case 'OPEN_BOT':
      return { ...state, phase: 'opening' };
    case 'TOKEN_OK':
      // A new token: a new 10 minute window.
      return { ...state, phase: 'waiting', startedAt: event.now, url: event.url };
    case 'TOKEN_FAILED':
      return { ...state, phase: 'error' };
    case 'STATUS':
      if (event.linked) return { ...state, phase: 'linked' };
      return (state.phase === 'waiting' || state.phase === 'opening') && expired(state, event.now)
        ? { ...state, phase: 'timeout' }
        : state;
    case 'TICK':
      return (state.phase === 'waiting' || state.phase === 'opening') && expired(state, event.now)
        ? { ...state, phase: 'timeout' }
        : state;
    case 'VISIBILITY':
      return { ...state, hidden: event.hidden };
  }
}

/** Poll now? Only while waiting, in a visible tab, inside the 10 minute window. */
export function shouldPoll(state: LinkState, now: number): boolean {
  return (
    (state.phase === 'waiting' || state.phase === 'opening') &&
    !state.hidden &&
    !expired(state, now)
  );
}

export function linkStatusText(state: LinkState): string {
  switch (state.phase) {
    case 'opening':
      return 'פותח את הבוט…';
    case 'waiting':
      return state.url ? 'מחכה לחיבור… אחרי ״Start״ בטלגרם זה יקרה לבד.' : '';
    case 'linked':
      return 'מחובר';
    case 'timeout':
      return 'עבר יותר מדי זמן. לחצו שוב על הכפתור כדי לקבל קישור חדש.';
    case 'error':
      return 'לא הצלחנו ליצור קישור. נסו שוב.';
  }
}

/** What the page does after a failed send. */
export type SendFailure = { action: 'link' } | { action: 'toast'; text: string };

export function sendFailure(status: number | undefined, data: unknown): SendFailure {
  const body = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  if (body.code === 'NOT_LINKED') return { action: 'link' };
  if (body.code === 'EMPTY_SCHEDULE') {
    return { action: 'toast', text: 'הלוז עדיין ריק. הוסיפו פעילות ונסו שוב.' };
  }
  if (body.code === 'TELEGRAM_UNAVAILABLE') {
    return {
      action: 'toast',
      text: body.unlinked
        ? 'הצ׳אט בטלגרם כבר לא זמין. לחצו שוב על ״הטיול מוכן״ כדי להתחבר מחדש.'
        : body.reason === 'blocked'
          ? 'הבוט חסום בטלגרם. בטלו את החסימה ונסו שוב.'
          : 'הבוט לא זמין כרגע. נסו שוב בעוד רגע.',
    };
  }
  if (status === 429) return { action: 'toast', text: 'יותר מדי שליחות. נסו שוב בעוד דקה.' };
  return { action: 'toast', text: 'השליחה לטלגרם נכשלה. נסו שוב.' };
}

/** "הטיול מוכן, שלח ליוני" on the phone: how ready the schedule is. */
export type TripReadiness = {
  /** Days with at least one entry (a place or a block). */
  daysWithStops: number;
  /** Places in the schedule (blocks are not stops). */
  stops: number;
  /** 0-based days with nothing in them. */
  emptyDays: number[];
};

export function tripReadiness(
  items: readonly { kind: 'place' | 'block'; dayIndex: number }[],
  dayCount: number,
): TripReadiness {
  const perDay = Array.from({ length: dayCount }, () => 0);
  let stops = 0;
  for (const item of items) {
    if (item.dayIndex < 0 || item.dayIndex >= dayCount) continue;
    perDay[item.dayIndex] += 1;
    if (item.kind === 'place') stops += 1;
  }
  const emptyDays = perDay.flatMap((count, day) => (count === 0 ? [day] : []));
  return { daysWithStops: dayCount - emptyDays.length, stops, emptyDays };
}

/** The warning chip: "יום 6 ריק", "ימים 2, 6 ריקים", "4 ימים ריקים"; undefined when none. */
export function emptyDaysText(emptyDays: readonly number[]): string | undefined {
  if (emptyDays.length === 0) return undefined;
  if (emptyDays.length === 1) return `יום ${emptyDays[0] + 1} ריק`;
  if (emptyDays.length <= 3) return `ימים ${emptyDays.map((day) => day + 1).join(', ')} ריקים`;
  return `${emptyDays.length} ימים ריקים`;
}
