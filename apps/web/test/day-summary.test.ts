import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  categoryGroup,
  DAY_SUMMARY_TEXTS,
  daySummary,
  fullDayDate,
  phaseOf,
  phaseStarts,
  type SummaryEntry,
  stopsText,
} from '../src/utils/day-summary.ts';

const place = (category: string, time?: string): SummaryEntry => ({
  kind: 'place',
  category,
  time,
});
const summary = (entries: SummaryEntry[], dayIndex = 1, dayCount = 4) =>
  daySummary({ entries, dayIndex, dayCount });

describe('daySummary', () => {
  it('an empty day is open, with no stats', () => {
    const result = summary([]);
    assert.equal(result.title, DAY_SUMMARY_TEXTS.emptyTitle);
    assert.equal(result.description, DAY_SUMMARY_TEXTS.emptyDescription);
    assert.equal(result.stops, 0);
    assert.equal(result.span, undefined);
    assert.equal(result.mix, undefined);
  });

  it('an arrival day says so (with or without places)', () => {
    const arrival: SummaryEntry = { kind: 'block', blockType: 'AIRPORT_ARRIVAL', time: '10:00' };
    assert.equal(summary([arrival, place('museums')], 0).title, 'נחיתה ושיטוט ראשון');
    assert.equal(summary([arrival], 0).title, 'נחיתה והתמקמות');
  });

  it('a day of blocks only is a rest day with no stops', () => {
    const result = summary([{ kind: 'block', blockType: 'REST' }]);
    assert.equal(result.title, 'יום של מנוחה');
    assert.equal(result.stops, 0);
  });

  it('the last day of a longer trip', () => {
    assert.equal(summary([place('museums')], 3, 4).title, 'בוקר אחרון בעיר');
    const full = [place('museums'), place('restaurants'), place('shopping')];
    assert.equal(summary(full, 3, 4).title, 'יום אחרון בעיר');
    // A one-day trip is not "the last day".
    assert.notEqual(summary([place('museums')], 0, 1).title, 'בוקר אחרון בעיר');
  });

  it('picks a theme from the activities, not the meals', () => {
    const beach = [
      place('coffee_and_cafes'),
      place('beaches'),
      place('restaurants'),
      place('water_sports'),
    ];
    assert.equal(summary(beach).title, 'יום של חוף וים');
    const markets = [place('local_markets'), place('street_food'), place('restaurants')];
    assert.equal(summary(markets).title, 'בין הסמטאות והטעמים');
    assert.equal(summary([place('restaurants'), place('coffee_and_cafes')]).title, 'יום של טעמים');
  });

  it('a mixed day without a clear theme', () => {
    const mixed = [place('museums'), place('beaches'), place('shopping'), place('nightlife')];
    assert.equal(summary(mixed).title, DAY_SUMMARY_TEXTS.mixedTitle);
  });

  it('the description lists what the day has, in order, and rest time', () => {
    const entries: SummaryEntry[] = [
      place('museums'),
      place('restaurants'),
      { kind: 'block', blockType: 'NAP' },
      place('bars_and_cocktails'),
    ];
    assert.equal(
      summary(entries).description,
      'בתוכנית: אתרים ותרבות, אוכל טוב, ערב בחוץ וזמן למנוחה.',
    );
  });

  it('counts places only, and shows the span when the first and last have times', () => {
    const entries: SummaryEntry[] = [
      { kind: 'block', blockType: 'REST', time: '09:30' },
      place('museums'),
      place('restaurants', '19:00'),
    ];
    const result = summary(entries);
    assert.equal(result.stops, 2);
    assert.equal(result.span, '09:30–19:00');
    assert.equal(summary([place('museums', '10:00'), place('museums')]).span, undefined);
    assert.equal(summary([place('museums', '10:00')]).span, undefined);
  });

  it('the mix shows two kinds or more, one without a number', () => {
    const entries = [
      place('museums'),
      place('beaches'),
      place('restaurants'),
      place('coffee_and_cafes'),
    ];
    assert.equal(summary(entries).mix, '2 אטרקציות · מסעדה · בית קפה');
    assert.equal(summary([place('museums'), place('beaches')]).mix, undefined);
  });

  it('a place still loading (no category) still counts as a stop', () => {
    const result = summary([{ kind: 'place' }, place('museums')]);
    assert.equal(result.stops, 2);
    assert.ok(result.title.length > 0);
  });

  it('is deterministic', () => {
    const entries = [place('museums', '10:00'), place('restaurants', '13:00')];
    assert.deepEqual(summary(entries), summary(entries));
  });
});

describe('helpers', () => {
  it('stopsText', () => {
    assert.equal(stopsText(1), 'תחנה אחת');
    assert.equal(stopsText(5), '5 תחנות');
  });

  it('fullDayDate', () => {
    assert.equal(fullDayDate('2026-12-29'), 'יום שלישי · 29 בדצמבר');
    assert.equal(fullDayDate('2027-01-02'), 'יום שבת · 2 בינואר');
  });

  it('categoryGroup', () => {
    assert.equal(categoryGroup('beaches'), 'outdoors');
    assert.equal(categoryGroup('unknown'), 'other');
    assert.equal(categoryGroup(undefined), 'other');
  });
});

describe('phases', () => {
  it('phaseOf uses the boundaries 12, 15 and 18', () => {
    assert.equal(phaseOf('11:59'), 'morning');
    assert.equal(phaseOf('12:00'), 'noon');
    assert.equal(phaseOf('15:00'), 'afternoon');
    assert.equal(phaseOf('18:00'), 'evening');
  });

  it('no phases under 4 timed entries', () => {
    const entries = [{ time: '09:00' }, { time: '13:00' }, { time: '20:00' }, {}, {}];
    assert.equal(phaseStarts(entries).size, 0);
  });

  it('labels the first entry of each new phase, skipping untimed ones', () => {
    const entries = [
      { time: '09:30' },
      { time: '11:00' },
      {},
      { time: '13:30' },
      { time: '17:00' },
      { time: '20:00' },
      { time: '22:00' },
    ];
    assert.deepEqual(
      [...phaseStarts(entries)],
      [
        [0, 'morning'],
        [3, 'noon'],
        [4, 'afternoon'],
        [5, 'evening'],
      ],
    );
  });
});
