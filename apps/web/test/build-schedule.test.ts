import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BUILD_ERROR_TEXT,
  BUILD_TEXTS,
  buildButtonLabel,
  buildErrorKind,
  type BuildState,
  buildStep,
  initialBuildState,
  schedulePlaceIds,
  statsMessage,
} from '../src/utils/build-schedule.ts';
import { checkFlightTimes, FLIGHT_TEXTS } from '../src/utils/flight-times.ts';
import type { ScheduleEntry } from '../src/utils/schedule.ts';

const previous: ScheduleEntry[] = [
  { kind: 'place', placeId: 'p1', dayIndex: 0, order: 0 },
  { kind: 'block', itemId: 'b1', blockType: 'NAP', dayIndex: 0, order: 1 },
];
const stats = {
  filled: 10,
  borrowed: 0,
  skipped: 0,
  droppedForLimit: 0,
  hoursChecked: false,
  placesWithHours: 0,
  closedSkips: 0,
  candidates: 30,
};

/** Runs events from a state; returns the final state and the effects in order. */
function run(state: BuildState, ...events: Parameters<typeof buildStep>[1][]) {
  const effects: string[] = [];
  for (const event of events) {
    const result = buildStep(state, event);
    state = result.state;
    if (result.effect) effects.push(result.effect);
  }
  return { state, effects };
}

const built = (editSeq = 3, seed = 11) =>
  ({ type: 'BUILT', previous, editSeq, seed, info: null }) as const;

describe('build flow: confirm', () => {
  it('an empty schedule builds at once', () => {
    const { state, effects } = run(initialBuildState, { type: 'CLICK', hasItems: false });
    assert.equal(state.phase, 'building');
    assert.deepEqual(effects, ['GENERATE']);
  });

  it('a schedule with items asks first; "כן, בנה" builds, "ביטול" does nothing', () => {
    const asked = run(initialBuildState, { type: 'CLICK', hasItems: true });
    assert.equal(asked.state.phase, 'confirming');
    assert.deepEqual(asked.effects, []);

    const yes = run(asked.state, { type: 'CONFIRM' });
    assert.equal(yes.state.phase, 'building');
    assert.deepEqual(yes.effects, ['GENERATE']);

    const no = run(asked.state, { type: 'CANCEL' });
    assert.equal(no.state.phase, 'idle');
    assert.deepEqual(no.effects, []);
  });

  it('ignores clicks while building or asking', () => {
    const building = run(initialBuildState, { type: 'CLICK', hasItems: false }).state;
    assert.deepEqual(run(building, { type: 'CLICK', hasItems: false }).effects, []);
    const asking = run(initialBuildState, { type: 'CLICK', hasItems: true }).state;
    assert.deepEqual(run(asking, { type: 'CLICK', hasItems: true }).effects, []);
  });
});

describe('build flow: bar, undo and re-roll', () => {
  const afterBuild = run(initialBuildState, { type: 'CLICK', hasItems: false }, built()).state;

  it('a build opens the bar and the button reads "הגרל שוב"', () => {
    assert.equal(afterBuild.phase, 'idle');
    assert.deepEqual(afterBuild.bar, { previous, editSeq: 3, seed: 11 });
    assert.equal(buildButtonLabel(afterBuild), BUILD_TEXTS.reroll);
    assert.equal(buildButtonLabel(initialBuildState), BUILD_TEXTS.build);
  });

  it('re-roll while the bar is open replaces without asking, and undo still goes to the first schedule', () => {
    const reroll = run(afterBuild, { type: 'CLICK', hasItems: true });
    assert.equal(reroll.state.phase, 'building');
    assert.deepEqual(reroll.effects, ['GENERATE']);
    const second = run(reroll.state, {
      type: 'BUILT',
      previous: [],
      editSeq: 5,
      seed: 22,
      info: null,
    }).state;
    assert.equal(second.bar?.previous, previous);
    assert.equal(second.bar?.seed, 22);
  });

  it('after the bar closed, a new build asks again', () => {
    const hidden = run(afterBuild, { type: 'HIDE_BAR' }).state;
    assert.equal(hidden.bar, null);
    assert.equal(run(hidden, { type: 'CLICK', hasItems: true }).state.phase, 'confirming');
  });

  it('undo restores, then closes the bar with a message', () => {
    const undo = run(afterBuild, { type: 'UNDO' });
    assert.equal(undo.state.phase, 'undoing');
    assert.deepEqual(undo.effects, ['RESTORE']);
    const done = run(undo.state, { type: 'UNDONE' }).state;
    assert.equal(done.bar, null);
    assert.equal(done.message?.text, BUILD_TEXTS.undone);
  });

  it('a failed undo keeps the bar (try again); a conflict closes it', () => {
    const undoing = run(afterBuild, { type: 'UNDO' }).state;
    const failed = run(undoing, { type: 'UNDO_FAILED', kind: 'save_failed' }).state;
    assert.ok(failed.bar);
    assert.equal(failed.message?.kind, 'error');
    const conflict = run(undoing, { type: 'UNDO_FAILED', kind: 'conflict' }).state;
    assert.equal(conflict.bar, null);
    assert.equal(conflict.message?.text, BUILD_ERROR_TEXT.conflict);
  });

  it('an edit by the user closes the bar; the same counter does not', () => {
    assert.ok(run(afterBuild, { type: 'EDITED', editSeq: 3 }).state.bar);
    assert.equal(run(afterBuild, { type: 'EDITED', editSeq: 4 }).state.bar, null);
  });

  it('the bar does not close while undoing', () => {
    const undoing = run(afterBuild, { type: 'UNDO' }).state;
    assert.ok(run(undoing, { type: 'HIDE_BAR' }).state.bar);
    assert.ok(run(undoing, { type: 'EDITED', editSeq: 9 }).state.bar);
  });

  it('a failed re-roll keeps the bar; a build conflict closes it', () => {
    const rolling = run(afterBuild, { type: 'CLICK', hasItems: true }).state;
    const failed = run(rolling, { type: 'BUILD_FAILED', kind: 'rate_limit' }).state;
    assert.ok(failed.bar);
    assert.equal(failed.message?.text, BUILD_ERROR_TEXT.rate_limit);
    assert.equal(run(rolling, { type: 'BUILD_FAILED', kind: 'conflict' }).state.bar, null);
  });

  it('the stats line shows only when slots were skipped', () => {
    assert.equal(statsMessage(stats), null);
    assert.equal(statsMessage({ ...stats, skipped: 2 }), BUILD_TEXTS.skipped);
    const withInfo = run(
      initialBuildState,
      { type: 'CLICK', hasItems: false },
      {
        type: 'BUILT',
        previous,
        editSeq: 0,
        seed: 1,
        info: BUILD_TEXTS.skipped,
      },
    ).state;
    assert.deepEqual(withInfo.message, { kind: 'info', text: BUILD_TEXTS.skipped });
  });
});

describe('build errors', () => {
  const apiError = (status: number, data?: unknown, message = 'x') =>
    Object.assign(new Error(message), { status, data });

  it('maps statuses and codes to messages', () => {
    assert.equal(buildErrorKind(apiError(422, { code: 'NOT_ENOUGH_PLACES' })), 'not_enough');
    assert.equal(buildErrorKind(apiError(503)), 'daily_limit');
    assert.equal(buildErrorKind(apiError(429)), 'rate_limit');
    assert.equal(buildErrorKind(apiError(409)), 'conflict');
    assert.equal(
      buildErrorKind(apiError(400, undefined, 'Trip has no coordinates yet')),
      'no_location',
    );
    assert.equal(buildErrorKind(apiError(500)), 'generic');
    assert.equal(buildErrorKind(new TypeError('Failed to fetch')), 'network');
    assert.equal(buildErrorKind('weird'), 'generic');
  });

  it('every kind has Hebrew text', () => {
    for (const text of Object.values(BUILD_ERROR_TEXT)) assert.ok(text.length > 5);
  });
});

describe('schedulePlaceIds', () => {
  it('lists the places once, without blocks', () => {
    assert.deepEqual(
      schedulePlaceIds([...previous, { kind: 'place', placeId: 'p2', dayIndex: 1, order: 0 }]),
      ['p1', 'p2'],
    );
  });
});

describe('checkFlightTimes', () => {
  it('accepts empty and valid times', () => {
    assert.deepEqual(checkFlightTimes('', '', '2026-12-01', '2026-12-03'), { ok: true });
    assert.deepEqual(checkFlightTimes('08:30', '23:59', '2026-12-01', '2026-12-03'), { ok: true });
    assert.deepEqual(checkFlightTimes('', '06:00', '2026-12-01', '2026-12-01'), { ok: true });
  });

  it('rejects a bad format', () => {
    for (const bad of ['8:30', '24:00', '12:60', 'noon']) {
      assert.deepEqual(checkFlightTimes(bad, '', '2026-12-01', '2026-12-03'), {
        ok: false,
        message: FLIGHT_TEXTS.badTime,
      });
    }
  });

  it('on a one-day trip the flight home must be after landing', () => {
    assert.deepEqual(checkFlightTimes('18:00', '09:00', '2026-12-01', '2026-12-01'), {
      ok: false,
      message: FLIGHT_TEXTS.sameDayOrder,
    });
    assert.deepEqual(checkFlightTimes('18:00', '09:00', '2026-12-01', '2026-12-02'), { ok: true });
  });
});
