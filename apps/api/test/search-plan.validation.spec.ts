import {
  MAX_QUERIES_PER_INTEREST,
  MAX_QUERIES_TOTAL,
  toInterest,
  validateSearchPlan,
} from '../src/search-plan/search-plan.validation';
import type { TripInterest } from '../src/trips/trip-options';

const ALL: TripInterest[] = ['museums', 'nightlife', 'restaurants', 'nature', 'beaches'];
const q = (interest: string, query: unknown) => ({ interest, query });

describe('validateSearchPlan (unit)', () => {
  it('keeps valid queries from {queries: [...]} or a bare array, trimmed and collapsed', () => {
    const plan = validateSearchPlan(
      {
        queries: [
          q('museums', '  modern art   museum Prague '),
          q('nightlife', 'jazz bar Old Town'),
        ],
      },
      ALL,
    );
    expect(plan).toEqual([
      { interest: 'museums', query: 'modern art museum Prague' },
      { interest: 'nightlife', query: 'jazz bar Old Town' },
    ]);
    expect(validateSearchPlan([q('nature', 'city park')], ALL)).toEqual([
      { interest: 'nature', query: 'city park' },
    ]);
  });

  it(`allows at most ${MAX_QUERIES_PER_INTEREST} queries per interest`, () => {
    const plan = validateSearchPlan(
      [1, 2, 3, 4, 5].map((n) => q('museums', `museum number ${n}`)),
      ALL,
    );
    expect(plan).toHaveLength(MAX_QUERIES_PER_INTEREST);
  });

  it(`allows at most ${MAX_QUERIES_TOTAL} queries in total`, () => {
    const many = ALL.flatMap((interest) =>
      [1, 2, 3].map((n) => q(interest, `${interest} idea ${n}`)),
    );
    expect(many).toHaveLength(15);
    expect(validateSearchPlan(many, ALL)).toHaveLength(MAX_QUERIES_TOTAL);
  });

  it('drops case-insensitive duplicates, also across interests', () => {
    expect(
      validateSearchPlan(
        [q('museums', 'Art Museum'), q('museums', 'art   museum'), q('nature', 'ART MUSEUM')],
        ALL,
      ),
    ).toEqual([{ interest: 'museums', query: 'Art Museum' }]);
  });

  it('drops empty, non-string, too long, URL and symbol-only queries', () => {
    const plan = validateSearchPlan(
      [
        q('museums', ''),
        q('museums', '   '),
        q('museums', 42),
        q('museums', 'x'.repeat(81)),
        q('museums', 'see https://example.com'),
        q('museums', 'www.example.org museum'),
        q('museums', 'best-museums.com'),
        q('museums', '!!! ???'),
        q('museums', 'line\u0007break'),
        q('museums', 'y'.repeat(80)),
      ],
      ALL,
    );
    expect(plan).toEqual([{ interest: 'museums', query: 'y'.repeat(80) }]);
  });

  it('drops interests the trip does not have, or that do not exist', () => {
    expect(
      validateSearchPlan(
        [q('hiking', 'trail'), q('shopping_sprees', 'mall'), q('museums', 'museum')],
        ['museums'],
      ),
    ).toEqual([{ interest: 'museums', query: 'museum' }]);
  });

  it('maps loose interest names to ids (case, spaces, &, legacy aliases)', () => {
    expect(toInterest('Bars & Cocktails')).toBe('bars_and_cocktails');
    expect(toInterest('local markets')).toBe('local_markets');
    expect(toInterest('fine_dining')).toBe('restaurants');
    expect(toInterest('unknown')).toBeNull();
    expect(toInterest(3)).toBeNull();
  });

  it('is a failure (null) when nothing valid remains or the shape is wrong', () => {
    expect(validateSearchPlan({ queries: [q('museums', '')] }, ALL)).toBeNull();
    expect(validateSearchPlan({ queries: [] }, ALL)).toBeNull();
    expect(validateSearchPlan({ plan: [] }, ALL)).toBeNull();
    expect(validateSearchPlan(null, ALL)).toBeNull();
    expect(validateSearchPlan('museum', ALL)).toBeNull();
  });
});
