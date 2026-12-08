import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addItem, removeItem, placeKey, type ScheduleEntry } from '../src/utils/schedule.ts';
import {
  REMOVE_CONFIRM_MS,
  REMOVE_CONFIRM_TEXTS,
  removeConfirmStep,
  SCHEDULE_BUTTON_TEXTS,
  scheduleButtonState,
} from '../src/utils/schedule-button.ts';

describe('scheduleButtonState', () => {
  it('a scheduled place shows "remove" with its day', () => {
    assert.deepEqual(scheduleButtonState(2, 'ready', 4), { kind: 'remove', dayIndex: 2 });
    assert.deepEqual(scheduleButtonState(0, 'ready', 1), { kind: 'remove', dayIndex: 0 });
  });

  it('a one-day trip adds directly', () => {
    assert.deepEqual(scheduleButtonState(undefined, 'ready', 1), { kind: 'add-direct' });
  });

  it('several days open the day menu', () => {
    assert.deepEqual(scheduleButtonState(undefined, 'ready', 3), {
      kind: 'add-menu',
      disabled: false,
    });
  });

  it('is disabled while the schedule loads, fails, or has no days', () => {
    for (const [status, days] of [
      ['loading', 3],
      ['error', 3],
      ['ready', 0],
    ] as const) {
      assert.deepEqual(scheduleButtonState(undefined, status, days), {
        kind: 'add-menu',
        disabled: true,
      });
    }
  });

  it('labels name the place and the day', () => {
    assert.equal(SCHEDULE_BUTTON_TEXTS.add, 'הוסף ליום');
    assert.equal(SCHEDULE_BUTTON_TEXTS.remove, 'הסר מהלוז');
    assert.equal(SCHEDULE_BUTTON_TEXTS.removeLabel('מוזיאון', 1), 'הסר את מוזיאון מהלוז (יום 2)');
  });
});

describe('add then remove (the button flow)', () => {
  it('a place is on one day only, so remove needs no day choice', () => {
    const first = addItem([], 'p1', 0, 3);
    assert.equal(first.error, undefined);
    const again = addItem(first.items, 'p1', 2, 3);
    assert.equal(again.error, 'DUPLICATE');
    const places = again.items.filter(
      (item): item is Extract<ScheduleEntry, { kind: 'place' }> => item.kind === 'place',
    );
    assert.equal(places.filter((item) => item.placeId === 'p1').length, 1);

    const removed = removeItem(again.items, placeKey('p1'));
    assert.equal(removed.length, 0);
  });
});

describe('removeConfirmStep ("הסר מהלוז" confirmation)', () => {
  const open = (owner: string, placeId: string, now = 1000) =>
    removeConfirmStep(null, { type: 'open', owner, placeId, now }).state;

  it('idle -> confirming -> removed', () => {
    const confirming = open('card-a', 'p1');
    assert.deepEqual(confirming, { owner: 'card-a', placeId: 'p1', openedAt: 1000 });
    const done = removeConfirmStep(confirming, { type: 'confirm', owner: 'card-a' });
    assert.equal(done.state, null);
    assert.equal(done.remove, 'p1');
  });

  it('times out after 5 seconds, not before, and never removes', () => {
    const confirming = open('card-a', 'p1', 1000);
    const early = removeConfirmStep(confirming, {
      type: 'tick',
      now: 1000 + REMOVE_CONFIRM_MS - 1,
    });
    assert.equal(early.state, confirming);
    assert.equal(early.timedOut, undefined);
    const late = removeConfirmStep(confirming, { type: 'tick', now: 1000 + REMOVE_CONFIRM_MS });
    assert.equal(late.state, null);
    assert.equal(late.timedOut, true);
    assert.equal(late.remove, undefined);
  });

  it('a tick with nothing open does nothing', () => {
    assert.deepEqual(removeConfirmStep(null, { type: 'tick', now: 99999 }), { state: null });
  });

  it('cancel closes without removing; focus returns only for Escape and "ביטול"', () => {
    for (const [reason, restore] of [
      ['escape', true],
      ['button', true],
      ['outside', false],
      ['blur', false],
    ] as const) {
      const result = removeConfirmStep(open('card-a', 'p1'), {
        type: 'cancel',
        owner: 'card-a',
        reason,
      });
      assert.equal(result.state, null, reason);
      assert.equal(result.remove, undefined, reason);
      assert.equal(result.restoreFocus, restore, reason);
    }
  });

  it('only one card asks at a time: opening another replaces the first', () => {
    const first = open('card-a', 'p1');
    const second = removeConfirmStep(first, {
      type: 'open',
      owner: 'card-b',
      placeId: 'p2',
      now: 2000,
    }).state;
    assert.equal(second?.owner, 'card-b');
    // The first card can no longer remove or cancel the open question.
    const staleYes = removeConfirmStep(second, { type: 'confirm', owner: 'card-a' });
    assert.equal(staleYes.state, second);
    assert.equal(staleYes.remove, undefined);
    const staleCancel = removeConfirmStep(second, {
      type: 'cancel',
      owner: 'card-a',
      reason: 'blur',
    });
    assert.equal(staleCancel.state, second);
  });

  it('confirm with nothing open does nothing', () => {
    const result = removeConfirmStep(null, { type: 'confirm', owner: 'card-a' });
    assert.equal(result.state, null);
    assert.equal(result.remove, undefined);
  });

  it('has the Hebrew texts', () => {
    assert.deepEqual(REMOVE_CONFIRM_TEXTS, {
      question: 'להסיר מהלוז?',
      yes: 'כן, הסר',
      no: 'ביטול',
    });
  });
});
