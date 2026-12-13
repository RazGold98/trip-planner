import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TRIP_INTERESTS, TRIP_PURPOSES } from '../../api/src/trips/trip-options.ts';
import { FLIGHT_TEXTS } from '../src/utils/flight-times.ts';
import {
  backAction,
  cameFromPreviousStep,
  checkDates,
  chipClosesCard,
  DISCOVER_CARDS,
  discoverCards,
  EMPTY_DRAFT,
  isCardSelected,
  morePurposes,
  OTHER_CARD_KEY,
  selectWho,
  showsChips,
  toggleCard,
  toggleKey,
  whoOf,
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

describe('wizard: who is traveling (step 3)', () => {
  it('switching the choice removes only the previous one of the four', () => {
    const start = ['food', 'culture'];
    const couple = selectWho(start, 'couples_getaway');
    assert.deepEqual(couple, ['couples_getaway', 'food', 'culture']);
    const family = selectWho(couple, 'family');
    assert.deepEqual(family, ['family', 'food', 'culture']);
    assert.equal(whoOf(family), 'family');
    // Picking the same again keeps one copy.
    assert.deepEqual(selectWho(family, 'family'), ['family', 'food', 'culture']);
    assert.equal(whoOf(['food']), null);
  });

  it('"עוד על הטיול" lists every other purpose the server sends, and only those', () => {
    const more = morePurposes([...TRIP_PURPOSES]);
    assert.equal(more.length, TRIP_PURPOSES.length - 4);
    for (const who of ['couples_getaway', 'family', 'friends', 'solo']) {
      assert.equal(more.includes(who), false);
    }
    assert.ok(more.includes('friends_party_trip'));
    assert.deepEqual(morePurposes(['family', 'business']), ['business']);
  });

  it('toggling a purpose never duplicates it', () => {
    assert.deepEqual(toggleKey(['solo'], 'food'), ['solo', 'food']);
    assert.deepEqual(toggleKey(['solo', 'food'], 'food'), ['solo']);
  });
});

describe('wizard: discover cards (step 4)', () => {
  it('maps all 25 server interests, each exactly once', () => {
    const mapped = DISCOVER_CARDS.flatMap((card) => card.interests);
    assert.equal(mapped.length, 25);
    assert.equal(new Set(mapped).size, mapped.length);
    assert.deepEqual([...mapped].sort(), [...TRIP_INTERESTS].sort());
    assert.equal(DISCOVER_CARDS.length, 7);
    for (const card of DISCOVER_CARDS) {
      for (const key of card.defaults) assert.ok(card.interests.includes(key), key);
    }
    // With the real list there is no "עוד" card.
    assert.equal(
      discoverCards([...TRIP_INTERESTS]).some((card) => card.key === OTHER_CARD_KEY),
      false,
    );
  });

  it('picking a card selects its defaults; un-picking removes all of its keys', () => {
    const [culture] = discoverCards(['museums', 'history_sites', 'architecture']);
    const picked = toggleCard(culture, ['restaurants']);
    assert.deepEqual(picked, ['restaurants', 'museums', 'history_sites']);
    assert.equal(isCardSelected(culture, picked), true);
    const more = toggleKey(picked, 'architecture');
    assert.deepEqual(toggleCard(culture, more), ['restaurants']);
  });

  it('removing the last chip of a card clears the card', () => {
    const [shopping] = discoverCards(['shopping', 'local_markets']);
    let interests = toggleCard(shopping, []);
    assert.deepEqual(interests, ['shopping']);
    interests = toggleKey(interests, 'shopping');
    assert.equal(isCardSelected(shopping, interests), false);
  });

  it('shows only what the server sends; an unknown interest gets an "עוד" card', () => {
    const cards = discoverCards(['hiking', 'golf', 'museums']);
    assert.deepEqual(
      cards.map((card) => [card.key, card.interests, card.defaults]),
      [
        ['culture', ['museums'], ['museums']],
        // Its defaults are missing: the first interest it has instead.
        ['nature', ['hiking'], ['hiking']],
        [OTHER_CARD_KEY, ['golf'], ['golf']],
      ],
    );
    assert.deepEqual(discoverCards([]), []);
  });
});

describe('wizard: discover card details', () => {
  it('a one-interest card opens no chips; "עוד" always does', () => {
    const cards = discoverCards([...TRIP_INTERESTS, 'golf']);
    const byKey = new Map(cards.map((card) => [card.key, card]));
    const rest = byKey.get('rest')!;
    assert.equal(rest.label, 'מנוחה וספא');
    assert.equal(showsChips(rest), false);
    assert.equal(showsChips(byKey.get('food')!), true);
    assert.equal(showsChips(byKey.get(OTHER_CARD_KEY)!), true);
    assert.equal(byKey.get(OTHER_CARD_KEY)!.interests.length, 1);
    // The rule is the count after the server's list: a card left with one interest opens none.
    const [shopping] = discoverCards(['shopping']);
    assert.equal(showsChips(shopping), false);
    // Picking a one-interest card picks that interest.
    assert.deepEqual(toggleCard(rest, []), ['spa_and_wellness']);
  });

  it('knows when a chip removal closes its card (focus then goes to the card)', () => {
    const [culture] = discoverCards(['museums', 'history_sites']);
    assert.equal(chipClosesCard(culture, ['museums', 'history_sites'], 'museums'), false);
    assert.equal(chipClosesCard(culture, ['museums'], 'museums'), true);
    // Adding a chip never closes the card.
    assert.equal(chipClosesCard(culture, ['museums'], 'history_sites'), false);
  });
});
