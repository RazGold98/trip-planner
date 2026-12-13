import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detailsSections,
  ratingLine,
  todayRowIndex,
  wrapIndex,
} from '../src/utils/place-details.ts';

const at = (iso: string) => Date.parse(iso);

describe('todayRowIndex (Monday = 0 ... Sunday = 6)', () => {
  it('uses the place offset for the day', () => {
    // Wednesday 2026-12-02 12:00 UTC
    assert.equal(todayRowIndex(at('2026-12-02T12:00:00Z'), 0), 2);
    assert.equal(todayRowIndex(at('2026-12-02T12:00:00Z'), 120), 2);
  });

  it('moves to the next day near midnight for a place ahead of UTC', () => {
    // Monday 22:30 UTC is already Tuesday 07:30 in Tokyo (+540).
    assert.equal(todayRowIndex(at('2026-11-30T22:30:00Z'), 0), 0);
    assert.equal(todayRowIndex(at('2026-11-30T22:30:00Z'), 540), 1);
  });

  it('moves to the previous day for a place behind UTC, and wraps Sunday/Monday', () => {
    // Monday 03:00 UTC is still Sunday 22:00 in New York (-300).
    assert.equal(todayRowIndex(at('2026-11-30T03:00:00Z'), -300), 6);
    // Sunday 23:30 UTC is Monday 00:30 at +60.
    assert.equal(todayRowIndex(at('2026-11-29T23:30:00Z'), 60), 0);
  });

  it("without an offset, the trip's zone decides the day", () => {
    // Monday 22:30 UTC: already Tuesday in Tokyo, still Monday in New York.
    assert.equal(todayRowIndex(at('2026-11-30T22:30:00Z'), undefined, 'Asia/Tokyo'), 1);
    assert.equal(todayRowIndex(at('2026-11-30T22:30:00Z'), undefined, 'America/New_York'), 0);
    // The place's own offset still wins over the zone.
    assert.equal(todayRowIndex(at('2026-11-30T22:30:00Z'), 0, 'Asia/Tokyo'), 0);
  });

  it('an unknown zone falls back to the browser day', () => {
    const now = Date.now();
    assert.equal(todayRowIndex(now, undefined, 'Mars/Base'), (new Date(now).getDay() + 6) % 7);
  });

  it('falls back to the browser day without an offset', () => {
    const now = Date.now();
    assert.equal(todayRowIndex(now), (new Date(now).getDay() + 6) % 7);
  });
});

describe('wrapIndex', () => {
  it('wraps forward and backward', () => {
    assert.equal(wrapIndex(0, 4), 0);
    assert.equal(wrapIndex(4, 4), 0);
    assert.equal(wrapIndex(-1, 4), 3);
    assert.equal(wrapIndex(9, 4), 1);
  });

  it('is 0 for an empty gallery or bad input', () => {
    assert.equal(wrapIndex(3, 0), 0);
    assert.equal(wrapIndex(Number.NaN, 3), 0);
  });
});

describe('detailsSections', () => {
  it('marks only the sections that have data', () => {
    assert.deepEqual(
      detailsSections({
        summary: '  ',
        rating: 4.2,
        weekdayDescriptions: [],
        photos: [{}],
        phone: '+1 2',
      }),
      { photos: true, summary: false, rating: true, hours: false, website: false, phone: true },
    );
    assert.deepEqual(detailsSections(undefined), {
      photos: false,
      summary: false,
      rating: false,
      hours: false,
      website: false,
      phone: false,
    });
  });
});

describe('ratingLine', () => {
  it('formats the rating with one decimal and the count in Hebrew', () => {
    assert.equal(ratingLine(4.6, 1284), '4.6 (1,284 דירוגים)');
    assert.equal(ratingLine(4, 1), '4.0 (דירוג אחד)');
    assert.equal(ratingLine(4.55), '4.5');
    assert.equal(ratingLine(3.9, 0), '3.9');
  });
});
