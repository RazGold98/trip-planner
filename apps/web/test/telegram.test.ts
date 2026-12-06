import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  initialLinkState,
  type LinkEvent,
  linkReducer,
  type LinkState,
  linkStatusText,
  POLL_WINDOW_MS,
  readyButtonState,
  sendFailure,
  shouldPoll,
} from '../src/utils/telegram.ts';

const run = (state: LinkState, ...events: LinkEvent[]) => events.reduce(linkReducer, state);

describe('"הטיול מוכן" button state', () => {
  it('is loading until the status is known', () => {
    assert.equal(readyButtonState({ enabled: undefined, sending: false }), 'loading');
  });

  it('stays "בקרוב" when the bot is off', () => {
    assert.equal(readyButtonState({ enabled: false, sending: false }), 'soon');
    assert.equal(readyButtonState({ enabled: false, sending: true }), 'soon');
  });

  it('is ready when the bot is on, and sending while it sends', () => {
    assert.equal(readyButtonState({ enabled: true, sending: false }), 'ready');
    assert.equal(readyButtonState({ enabled: true, sending: true }), 'sending');
  });
});

describe('link dialog polling', () => {
  const t0 = 1_000_000;

  it('polls from the start, in a visible tab', () => {
    const state = initialLinkState(t0);
    assert.equal(state.phase, 'waiting');
    assert.equal(shouldPoll(state, t0), true);
    assert.equal(linkStatusText(state), '');
  });

  it('does not poll in a hidden tab, and resumes when visible', () => {
    const hidden = run(initialLinkState(t0), { type: 'VISIBILITY', hidden: true });
    assert.equal(shouldPoll(hidden, t0 + 3000), false);
    const visible = run(hidden, { type: 'VISIBILITY', hidden: false });
    assert.equal(shouldPoll(visible, t0 + 6000), true);
    assert.equal(initialLinkState(t0, true).hidden, true);
  });

  it('opens the bot: keeps polling, then waits with the link', () => {
    const opening = run(initialLinkState(t0), { type: 'OPEN_BOT' });
    assert.equal(opening.phase, 'opening');
    assert.equal(shouldPoll(opening, t0), true);
    const waiting = run(opening, { type: 'TOKEN_OK', url: 'https://t.me/x?start=y', now: t0 + 5 });
    assert.equal(waiting.phase, 'waiting');
    assert.equal(waiting.url, 'https://t.me/x?start=y');
    assert.match(linkStatusText(waiting), /מחכה לחיבור/);
  });

  it('becomes linked on a linked status and stops polling for good', () => {
    const linked = run(initialLinkState(t0), { type: 'STATUS', linked: true, now: t0 + 3000 });
    assert.equal(linked.phase, 'linked');
    assert.equal(shouldPoll(linked, t0 + 6000), false);
    assert.equal(linkStatusText(linked), 'מחובר');
    // Nothing moves it back.
    assert.equal(
      run(linked, { type: 'STATUS', linked: false, now: t0 + 9000 }, { type: 'TOKEN_FAILED' })
        .phase,
      'linked',
    );
  });

  it('stays waiting on a not-linked status inside the window', () => {
    const state = run(initialLinkState(t0), { type: 'STATUS', linked: false, now: t0 + 3000 });
    assert.equal(state.phase, 'waiting');
    assert.equal(shouldPoll(state, t0 + 6000), true);
  });

  it('stops after 10 minutes (tick or status)', () => {
    const start = initialLinkState(t0);
    assert.equal(shouldPoll(start, t0 + POLL_WINDOW_MS - 1), true);
    assert.equal(shouldPoll(start, t0 + POLL_WINDOW_MS), false);
    const byTick = run(start, { type: 'TICK', now: t0 + POLL_WINDOW_MS });
    assert.equal(byTick.phase, 'timeout');
    const byStatus = run(start, { type: 'STATUS', linked: false, now: t0 + POLL_WINDOW_MS + 1 });
    assert.equal(byStatus.phase, 'timeout');
    assert.match(linkStatusText(byTick), /קישור חדש/);
  });

  it('a new link starts a new 10 minute window (also after a timeout)', () => {
    const timedOut = run(initialLinkState(t0), { type: 'TICK', now: t0 + POLL_WINDOW_MS });
    const later = t0 + POLL_WINDOW_MS + 1000;
    const again = run(timedOut, { type: 'OPEN_BOT' }, { type: 'TOKEN_OK', url: 'u', now: later });
    assert.equal(again.phase, 'waiting');
    assert.equal(shouldPoll(again, later + POLL_WINDOW_MS - 1), true);
  });

  it('a link token failure shows an error and stops polling', () => {
    const failed = run(initialLinkState(t0), { type: 'OPEN_BOT' }, { type: 'TOKEN_FAILED' });
    assert.equal(failed.phase, 'error');
    assert.equal(shouldPoll(failed, t0), false);
    assert.match(linkStatusText(failed), /נסו שוב/);
  });
});

describe('send errors', () => {
  it('opens the link dialog when not linked', () => {
    assert.deepEqual(sendFailure(409, { code: 'NOT_LINKED' }), { action: 'link' });
  });

  it('explains an empty schedule, a blocked bot, a gone chat and a busy bot', () => {
    assert.match(textOf(409, { code: 'EMPTY_SCHEDULE' }), /הלוז עדיין ריק/);
    assert.match(
      textOf(502, { code: 'TELEGRAM_UNAVAILABLE', reason: 'blocked', unlinked: false }),
      /חסום/,
    );
    assert.match(textOf(502, { code: 'TELEGRAM_UNAVAILABLE', unlinked: true }), /להתחבר מחדש/);
    assert.match(textOf(502, { code: 'TELEGRAM_UNAVAILABLE', reason: 'unavailable' }), /לא זמין/);
  });

  it('says to wait on 429 and to try again otherwise', () => {
    assert.match(textOf(429, {}), /בעוד דקה/);
    assert.match(textOf(500, undefined), /נסו שוב/);
    assert.match(textOf(undefined, undefined), /נסו שוב/);
  });
});

function textOf(status: number | undefined, data: unknown): string {
  const failure = sendFailure(status, data);
  assert.equal(failure.action, 'toast');
  return failure.action === 'toast' ? failure.text : '';
}
