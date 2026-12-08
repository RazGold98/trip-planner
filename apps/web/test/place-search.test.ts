import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Place, PlaceSearchResult } from '../src/api/trips.ts';
import {
  addErrorMessage,
  checkQuery,
  markInBank,
  rowReason,
  SEARCH_TEXTS,
  searchErrorMessage,
  searchStateFor,
  shownToReveal,
  withAddedPlace,
  withoutPlace,
} from '../src/utils/place-search.ts';

const row = (overrides: Partial<PlaceSearchResult> = {}): PlaceSearchResult => ({
  placeId: 'p1',
  name: 'Trattoria Da Enzo',
  category: 'restaurants',
  distanceMeters: 450,
  status: 'OPERATIONAL',
  operational: true,
  addable: true,
  inBank: false,
  ...overrides,
});

const place = (id: string, distanceMeters: number, extra: Partial<Place> = {}): Place => ({
  id,
  name: id,
  category: 'museums',
  lat: 0,
  lng: 0,
  distanceMeters,
  source: 'google',
  verified: true,
  ...extra,
});

/** An ApiError-like value (the helpers read status and data by shape). */
const apiError = (status: number, data?: unknown) =>
  Object.assign(new Error('x'), { status, data });

describe('checkQuery', () => {
  it('trims, folds spaces and needs 2 to 80 characters', () => {
    assert.deepEqual(checkQuery('  da   enzo '), { ok: true, q: 'da enzo' });
    assert.deepEqual(checkQuery(' a '), { ok: false, message: SEARCH_TEXTS.tooShort });
    assert.deepEqual(checkQuery('א'.repeat(81)), { ok: false, message: SEARCH_TEXTS.tooLong });
    assert.equal(checkQuery('קפה').ok, true);
  });
});

describe('search states', () => {
  it('no results gives the "not found" state, results the list', () => {
    assert.deepEqual(searchStateFor('x y', []), { status: 'empty', q: 'x y' });
    assert.deepEqual(searchStateFor('x y', [row()]), {
      status: 'results',
      q: 'x y',
      results: [row()],
    });
    assert.equal(SEARCH_TEXTS.noResults, 'לא מצאנו. נסו לכתוב את שם המקום יחד עם העיר');
  });

  it('error messages: daily limit (503), rate limit (429), anything else', () => {
    assert.equal(searchErrorMessage(apiError(503)), SEARCH_TEXTS.dailyLimit);
    assert.equal(searchErrorMessage(apiError(429)), SEARCH_TEXTS.rateLimit);
    assert.equal(searchErrorMessage(new TypeError('Failed to fetch')), SEARCH_TEXTS.network);
    assert.equal(searchErrorMessage(apiError(502)), SEARCH_TEXTS.network);
  });

  it('a row that is not operating shows a short reason and no add button', () => {
    assert.equal(rowReason(row()), null);
    assert.equal(
      rowReason(row({ addable: false, status: 'CLOSED_PERMANENTLY', operational: false })),
      'סגור לצמיתות',
    );
    assert.equal(
      rowReason(row({ addable: false, status: 'CLOSED_TEMPORARILY', operational: false })),
      'סגור זמנית',
    );
    assert.equal(
      rowReason(row({ addable: false, status: 'STATUS_UNKNOWN', operational: false })),
      'לא ידוע אם פעיל כרגע',
    );
    assert.equal(
      rowReason(row({ addable: false, reason: 'NO_CATEGORY', category: undefined })),
      'סוג המקום לא מתאים לבנק',
    );
  });

  it('after adding, the row is marked as in the bank', () => {
    const state = searchStateFor('q', [row(), row({ placeId: 'p2' })]);
    const next = markInBank(state, 'p2');
    assert.ok(next.status === 'results');
    assert.deepEqual(
      next.results.map((r) => r.inBank),
      [false, true],
    );
    assert.deepEqual(markInBank({ status: 'idle' }, 'p2'), { status: 'idle' });
  });
});

describe('adding and removing in the bank list', () => {
  it('adds once, as custom, in distance order', () => {
    const list = [place('a', 100), place('b', 900)];
    const added = withAddedPlace(list, place('c', 500));
    assert.deepEqual(
      added.map((p) => p.id),
      ['a', 'c', 'b'],
    );
    assert.equal(added[1].custom, true);
    // Already there (e.g. "already in bank"): no repeat.
    const again = withAddedPlace(added, place('c', 500));
    assert.equal(again.length, 3);
  });

  it('removes by id', () => {
    assert.deepEqual(
      withoutPlace([place('a', 1), place('b', 2)], 'a').map((p) => p.id),
      ['b'],
    );
  });

  it('add errors: expired search, the 50 limit, rate limit, daily limit, other', () => {
    assert.equal(
      addErrorMessage(apiError(400, { code: 'PLACE_NOT_FROM_SEARCH' })),
      SEARCH_TEXTS.expired,
    );
    assert.equal(
      addErrorMessage(apiError(409, { code: 'CUSTOM_PLACES_LIMIT' })),
      SEARCH_TEXTS.limit,
    );
    assert.equal(addErrorMessage(apiError(429)), SEARCH_TEXTS.rateLimit);
    assert.equal(addErrorMessage(apiError(503)), SEARCH_TEXTS.dailyLimit);
    assert.equal(addErrorMessage(new Error('offline')), SEARCH_TEXTS.addFailed);
  });

  it('shows enough pages to reveal a card ("כבר בבנק" / after adding)', () => {
    assert.equal(shownToReveal(3, 24, 24), 24);
    assert.equal(shownToReveal(24, 24, 24), 48);
    assert.equal(shownToReveal(70, 24, 24), 72);
  });
});
