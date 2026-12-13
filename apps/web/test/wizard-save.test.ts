import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advanceTarget,
  buildTripBody,
  destinationKey,
  EMPTY_DRAFT,
  shortList,
  summaryDates,
  type WizardDraft,
} from '../src/utils/trip-wizard.ts';
import { isDestinationChange } from '../src/utils/destination-form.ts';
import {
  clearWizard,
  type DraftStorage,
  filterDraft,
  hasChoices,
  loadWizard,
  parseSavedWizard,
  saveWizard,
  serializeWizard,
  WIZARD_DRAFT_KEY,
} from '../src/utils/wizard-draft.ts';

const draft: WizardDraft = {
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  arrivalTime: '',
  departureTime: '',
  purposes: ['couples_getaway'],
  interests: ['restaurants', 'museums'],
  notes: '',
};

const rome = {
  destinationCity: 'רומא',
  destinationCountry: 'איטליה',
  destinationPlaceId: 'city-1',
  destinationCityHe: 'רומא',
  destinationCountryHe: 'איטליה',
  destinationLat: 41.9,
  destinationLng: 12.5,
};

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const blocked: DraftStorage = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
  removeItem: () => {
    throw new Error('SecurityError');
  },
};

describe('wizard: trip body', () => {
  it('a hotel picked from the list: its address, place id and coordinates', () => {
    const body = buildTripBody({
      destination: rome,
      hotelName: '  Hotel Roma ',
      pickedHotel: { placeId: 'hotel-1', address: 'Via Roma 1', lat: 41.89, lng: 12.49 },
      hotelAddress: 'ignored',
      draft: { ...draft, arrivalTime: '10:30', notes: '  שקט בבקשה ' },
    });
    assert.deepEqual(body, {
      ...rome,
      hotelName: 'Hotel Roma',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      purposes: ['couples_getaway'],
      interests: ['restaurants', 'museums'],
      hotelAddress: 'Via Roma 1',
      notes: 'שקט בבקשה',
      arrivalTime: '10:30',
      googlePlaceId: 'hotel-1',
      lat: 41.89,
      lng: 12.49,
    });
  });

  it('a typed hotel name: the typed address, no place id or coordinates', () => {
    const body = buildTripBody({
      destination: rome,
      hotelName: 'מלון של דודה',
      pickedHotel: null,
      hotelAddress: ' רחוב 5 ',
      draft,
    });
    assert.equal(body.hotelAddress, 'רחוב 5');
    assert.equal('googlePlaceId' in body, false);
    assert.equal('lat' in body, false);
    assert.equal('lng' in body, false);
  });

  it('a typed city (search down) and empty optional fields: none of them is sent', () => {
    const body = buildTripBody({
      destination: { destinationCity: 'עיר', destinationCountry: 'ארץ' },
      hotelName: 'מלון',
      pickedHotel: null,
      hotelAddress: '   ',
      draft: { ...draft, notes: '  ', arrivalTime: ' ', interests: [] },
    });
    assert.deepEqual(body, {
      destinationCity: 'עיר',
      destinationCountry: 'ארץ',
      hotelName: 'מלון',
      startDate: '2026-12-01',
      endDate: '2026-12-07',
      purposes: ['couples_getaway'],
      interests: [],
    });
  });
});

describe('wizard: the city a hotel belongs to', () => {
  it('a picked city is its place id; a typed one is its city and country', () => {
    assert.equal(destinationKey(rome), 'place:city-1');
    assert.equal(
      destinationKey({ destinationCity: ' Rome  City', destinationCountry: 'Italy ' }),
      'text:rome city|italy',
    );
    assert.equal(destinationKey(null), undefined);
  });

  it('a typed city changed after the hotel clears it; the same city (any case) does not', () => {
    const before = destinationKey({ destinationCity: 'Rome', destinationCountry: 'Italy' });
    const same = destinationKey({ destinationCity: ' rome', destinationCountry: 'ITALY' })!;
    const other = destinationKey({ destinationCity: 'Milan', destinationCountry: 'Italy' })!;
    assert.equal(isDestinationChange(before, same), false);
    assert.equal(isDestinationChange(before, other), true);
    // Typed, then picked (or the other way): a change too.
    assert.equal(isDestinationChange(before, destinationKey(rome)!), true);
    // No hotel city known yet: nothing to clear.
    assert.equal(isDestinationChange(undefined, other), false);
  });
});

describe('wizard: summary', () => {
  it('shortens a long list', () => {
    assert.equal(shortList([]), '');
    assert.equal(shortList(['מסעדות']), 'מסעדות');
    assert.equal(shortList(['מסעדות', 'מוזיאונים', 'חופים']), 'מסעדות, מוזיאונים, חופים');
    assert.equal(
      shortList(['מסעדות', 'מוזיאונים', 'חופים', 'ספא', 'קניות']),
      'מסעדות, מוזיאונים ועוד 3',
    );
  });

  it('dates with the trip length', () => {
    assert.match(summaryDates('2026-12-01', '2026-12-07'), /^1 .+ – 7 .+ · 7 ימים$/);
    assert.equal(summaryDates('', '2026-12-07'), '');
  });

  it('"המשך" after editing a step from the summary returns straight to step 5', () => {
    const complete = { draft, hasDestination: true, hasHotel: false };
    assert.deepEqual(advanceTarget(2, 5, complete), { step: 5, replace: true });
    assert.deepEqual(advanceTarget(1, 5, complete), { step: 5, replace: true });
    // A step still missing data comes first.
    assert.deepEqual(advanceTarget(1, 5, { ...complete, draft: { ...draft, purposes: [] } }), {
      step: 3,
      replace: true,
    });
  });
});

describe('wizard: draft in sessionStorage', () => {
  it('saves and loads the draft and the step', () => {
    const storage = memoryStorage();
    saveWizard({ step: 4, draft }, storage);
    assert.deepEqual(loadWizard(storage), { step: 4, draft });
    clearWizard(storage);
    assert.equal(loadWizard(storage), null);
  });

  it('stores no city or hotel field, even when the draft object carries one', () => {
    const storage = memoryStorage();
    const leaky = {
      ...draft,
      destinationCity: 'רומא',
      destinationPlaceId: 'city-1',
      hotelName: 'Hotel Roma',
      hotelAddress: 'Via Roma 1',
      googlePlaceId: 'hotel-1',
      lat: 41.9,
      lng: 12.5,
      cityText: 'רומ',
    } as WizardDraft;
    saveWizard({ step: 5, draft: leaky }, storage);
    const raw = storage.data.get(WIZARD_DRAFT_KEY)!;
    const stored = JSON.parse(raw) as { draft: object };
    assert.deepEqual(Object.keys(stored).sort(), ['draft', 'step', 'v']);
    assert.deepEqual(Object.keys(stored.draft).sort(), [
      'arrivalTime',
      'departureTime',
      'endDate',
      'interests',
      'notes',
      'purposes',
      'startDate',
    ]);
    assert.doesNotMatch(raw, /רומא|Roma|city-1|hotel-1|41\.9|12\.5/);
  });

  it('a draft without choices is never kept, whatever its step', () => {
    const storage = memoryStorage();
    saveWizard({ step: 2, draft }, storage);
    saveWizard({ step: 1, draft: EMPTY_DRAFT }, storage);
    assert.equal(storage.data.size, 0);
    // A redirect from ?step=4 (or "back" from a saved trip) with nothing chosen.
    saveWizard({ step: 4, draft: EMPTY_DRAFT }, storage);
    assert.equal(storage.data.size, 0);
    assert.equal(hasChoices(EMPTY_DRAFT), false);
    assert.equal(hasChoices({ ...EMPTY_DRAFT, notes: '   ' }), false);
    assert.equal(hasChoices({ ...EMPTY_DRAFT, notes: 'x' }), true);
    assert.equal(hasChoices({ ...EMPTY_DRAFT, interests: ['museums'] }), true);
  });

  it('a stored draft without choices is not restored (no "שמרנו את הבחירות")', () => {
    const storage = memoryStorage();
    storage.setItem(WIZARD_DRAFT_KEY, serializeWizard({ step: 4, draft: EMPTY_DRAFT }));
    assert.equal(loadWizard(storage), null);
  });

  it('broken content, an unknown version or blocked storage give no draft and no error', () => {
    assert.equal(parseSavedWizard(null), null);
    assert.equal(parseSavedWizard('{not json'), null);
    assert.equal(parseSavedWizard('"text"'), null);
    assert.equal(parseSavedWizard('null'), null);
    assert.equal(parseSavedWizard(JSON.stringify({ v: 2, step: 3, draft })), null);
    assert.equal(parseSavedWizard(JSON.stringify({ step: 3, draft })), null);
    assert.equal(loadWizard(blocked), null);
    assert.doesNotThrow(() => saveWizard({ step: 2, draft }, blocked));
    assert.doesNotThrow(() => clearWizard(blocked));
    assert.equal(loadWizard(null), null);
  });

  it('bad fields come back empty; good ones stay', () => {
    const saved = parseSavedWizard(
      JSON.stringify({
        v: 1,
        step: 9,
        draft: {
          startDate: '1.12.2026',
          endDate: '2026-12-07',
          arrivalTime: '25:00',
          departureTime: '18:05',
          purposes: ['family', 3, 'family', null],
          interests: 'museums',
          notes: 'x'.repeat(600),
        },
      }),
    );
    assert.deepEqual(saved, {
      step: 1,
      draft: {
        startDate: '',
        endDate: '2026-12-07',
        arrivalTime: '',
        departureTime: '18:05',
        purposes: ['family'],
        interests: [],
        notes: 'x'.repeat(500),
      },
    });
    assert.equal(serializeWizard(saved!).includes('"v":1'), true);
  });

  it('drops purposes and interests the server no longer offers', () => {
    const options = { purposes: ['couples_getaway', 'family'], interests: ['museums'] };
    assert.deepEqual(filterDraft({ ...draft, purposes: ['old', 'couples_getaway'] }, options), {
      ...draft,
      purposes: ['couples_getaway'],
      interests: ['museums'],
    });
    // Nothing to drop: the same object (no needless re-render).
    const kept = { ...draft, interests: ['museums'] };
    assert.equal(filterDraft(kept, options), kept);
  });
});
