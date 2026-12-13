import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FLIGHT_TEXTS } from '../src/utils/flight-times.ts';
import {
  backAction,
  cameFromPreviousStep,
  checkDates,
  EMPTY_DRAFT,
  isStepComplete,
  parseStep,
  advanceTarget,
  resolveStep,
  tripLength,
  tripLengthText,
  type WizardDraft,
  type WizardProgress,
  WIZARD_TEXTS,
} from '../src/utils/trip-wizard.ts';

const dates: WizardDraft = { ...EMPTY_DRAFT, startDate: '2026-12-01', endDate: '2026-12-07' };
const progress = (over: Partial<WizardProgress> = {}): WizardProgress => ({
  draft: EMPTY_DRAFT,
  hasDestination: false,
  hasHotel: false,
  ...over,
});
/** City and dates done; who chosen. */
const throughWho = progress({
  hasDestination: true,
  draft: { ...dates, purposes: ['family'] },
});

describe('wizard: ?step= value', () => {
  it('accepts 1..5 only', () => {
    assert.equal(parseStep('1'), 1);
    assert.equal(parseStep('5'), 5);
    for (const bad of [null, undefined, '', '0', '6', '9', '-1', '2.5', 'abc', '02', ' 2', '22']) {
      assert.equal(parseStep(bad), null, String(bad));
    }
  });
});

describe('wizard: which step an address may open', () => {
  it('an invalid or missing step opens step 1', () => {
    assert.equal(resolveStep(null, progress()), 1);
    assert.equal(resolveStep(parseStep('xyz'), throughWho), 1);
  });

  it('never skips a step that is missing required data', () => {
    // No city: every later step goes back to step 1.
    assert.equal(resolveStep(2, progress()), 1);
    assert.equal(resolveStep(5, progress()), 1);
    // City, no dates: step 2.
    assert.equal(resolveStep(4, progress({ hasDestination: true })), 2);
    // City and dates, no "who": step 3.
    assert.equal(resolveStep(5, progress({ hasDestination: true, draft: dates })), 3);
  });

  it('opens the requested step when everything before it is complete', () => {
    assert.equal(resolveStep(2, progress({ hasDestination: true })), 2);
    assert.equal(resolveStep(3, progress({ hasDestination: true, draft: dates })), 3);
    // Step 4 is optional: step 5 opens right after "who".
    assert.equal(resolveStep(5, throughWho), 5);
    assert.equal(resolveStep(1, throughWho), 1);
  });

  it('after a refresh that lost only the city, the pick returns to the step the user was on', () => {
    const lostCity = { ...throughWho, hasDestination: false };
    assert.equal(resolveStep(5, lostCity), 1);
    const picked = { ...lostCity, hasDestination: true };
    // Back to the remembered step, replacing the entry (the history stays as it was).
    assert.deepEqual(advanceTarget(1, 5, picked), { step: 5, replace: true });
    assert.deepEqual(advanceTarget(1, 4, picked), { step: 4, replace: true });
    // Nothing to return to: step 2, as a new entry.
    assert.deepEqual(advanceTarget(1, null, picked), { step: 2, replace: false });
    // Still never past a step that is missing data (here: the dates).
    assert.deepEqual(advanceTarget(1, 5, progress({ hasDestination: true })), {
      step: 2,
      replace: true,
    });
  });

  it('"המשך" goes to the next step; never past step 5', () => {
    assert.deepEqual(advanceTarget(2, null, throughWho), { step: 3, replace: false });
    assert.deepEqual(advanceTarget(4, null, throughWho), { step: 5, replace: false });
    assert.deepEqual(advanceTarget(5, null, { ...throughWho, hasHotel: true }), {
      step: 5,
      replace: false,
    });
    // A remembered step that is not ahead is ignored.
    assert.deepEqual(advanceTarget(3, 2, throughWho), { step: 4, replace: false });
  });
});

describe('wizard: step completeness', () => {
  it('step 1 needs a city; step 5 needs a hotel; step 4 is optional', () => {
    assert.equal(isStepComplete(1, progress()), false);
    assert.equal(isStepComplete(1, progress({ hasDestination: true })), true);
    assert.equal(isStepComplete(4, progress()), true);
    assert.equal(isStepComplete(5, progress()), false);
    assert.equal(isStepComplete(5, progress({ hasHotel: true })), true);
  });

  it('step 3 needs one of the four "who" purposes; other purposes alone are not enough', () => {
    for (const who of ['couples_getaway', 'family', 'friends', 'solo']) {
      assert.equal(isStepComplete(3, progress({ draft: { ...dates, purposes: [who] } })), true);
    }
    assert.equal(isStepComplete(3, progress({ draft: { ...dates, purposes: ['food'] } })), false);
    assert.equal(isStepComplete(3, progress({ draft: dates })), false);
  });
});

describe('wizard: dates (step 2)', () => {
  it('both dates are required, with the error on the right field', () => {
    assert.deepEqual(checkDates(EMPTY_DRAFT), {
      ok: false,
      field: 'startDate',
      message: WIZARD_TEXTS.startRequired,
    });
    assert.deepEqual(checkDates({ ...EMPTY_DRAFT, startDate: '2026-12-01' }), {
      ok: false,
      field: 'endDate',
      message: WIZARD_TEXTS.endRequired,
    });
  });

  it('the return cannot be before the departure; the same day is fine', () => {
    assert.deepEqual(checkDates({ ...dates, endDate: '2026-11-30' }), {
      ok: false,
      field: 'endDate',
      message: WIZARD_TEXTS.endBeforeStart,
    });
    assert.deepEqual(checkDates({ ...dates, endDate: '2026-12-01' }), { ok: true });
    assert.deepEqual(checkDates(dates), { ok: true });
  });

  it('keeps the checkFlightTimes rules (optional, format, one-day order)', () => {
    assert.deepEqual(checkDates({ ...dates, arrivalTime: '09:30', departureTime: '18:00' }), {
      ok: true,
    });
    assert.deepEqual(checkDates({ ...dates, arrivalTime: '9:3' }), {
      ok: false,
      field: 'arrivalTime',
      message: FLIGHT_TEXTS.badTime,
    });
    assert.deepEqual(checkDates({ ...dates, departureTime: '25:00' }), {
      ok: false,
      field: 'departureTime',
      message: FLIGHT_TEXTS.badTime,
    });
    const oneDay = { ...dates, endDate: dates.startDate, arrivalTime: '14:00' };
    assert.deepEqual(checkDates({ ...oneDay, departureTime: '10:00' }), {
      ok: false,
      field: 'departureTime',
      message: FLIGHT_TEXTS.sameDayOrder,
    });
  });

  it('the trip length counts the arrival and the return day', () => {
    assert.equal(tripLength('2026-12-01', '2026-12-07'), 7);
    assert.equal(tripLength('2026-12-01', '2026-12-01'), 1);
    // Across a month end and a daylight-saving change.
    assert.equal(tripLength('2026-03-27', '2026-04-02'), 7);
    assert.equal(tripLength('2026-12-07', '2026-12-01'), null);
    assert.equal(tripLength('', '2026-12-01'), null);
    assert.equal(tripLengthText(1), 'יום אחד');
    assert.equal(tripLengthText(2), 'יומיים');
    assert.equal(tripLengthText(7), '7 ימים');
  });
});

describe('wizard: back (the button and the browser do the same)', () => {
  it('a step pushed by "המשך" from the step before: pop the history entry', () => {
    const state = { wizardStep: 3, from: 2 };
    assert.equal(cameFromPreviousStep(state, 3), true);
    assert.deepEqual(backAction(3, state), { kind: 'pop' });
  });

  it('opened by address, reloaded or reached otherwise: replace with the previous step (no loop)', () => {
    assert.deepEqual(backAction(3, null), { kind: 'replace', step: 2 });
    assert.deepEqual(backAction(3, { wizardStep: 2, from: 1 }), { kind: 'replace', step: 2 });
    // Pushed from a later step (e.g. editing from the summary): not a plain back.
    assert.deepEqual(backAction(2, { wizardStep: 2, from: 5 }), { kind: 'replace', step: 1 });
    assert.deepEqual(backAction(2, 'junk'), { kind: 'replace', step: 1 });
  });

  it('step 1 leaves the wizard', () => {
    assert.deepEqual(backAction(1, null), { kind: 'exit' });
  });
});
