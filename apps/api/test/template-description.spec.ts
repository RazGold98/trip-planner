import { RESTAURANT_SUBCATEGORIES } from '../src/places/google-type-map';
import { TRIP_INTERESTS } from '../src/trips/trip-options';
import {
  formatDistanceHe,
  PLACE_NOUNS,
  RESTAURANT_NOUNS,
  templateDescription,
} from '../src/descriptions/template-description';
import { checkDescription } from '../src/descriptions/description.validation';

describe('templateDescription (unit)', () => {
  it('matches the examples', () => {
    expect(templateDescription({ category: 'coffee_and_cafes', distanceMeters: 362 })).toBe(
      "בית קפה במרחק 362 מ' מהמלון",
    );
    expect(
      templateDescription({ category: 'restaurants', subcategory: 'pizza', distanceMeters: 247 }),
    ).toBe("מסעדת פיצה במרחק 247 מ' מהמלון");
  });

  it.each(TRIP_INTERESTS.map((interest) => [interest]))('has a noun for %s', (interest) => {
    const text = templateDescription({ category: interest, distanceMeters: 500 });
    expect(text).toBe(`${PLACE_NOUNS[interest]} במרחק 500 מ' מהמלון`);
    // The template itself would pass the same checks as the AI text.
    expect(checkDescription(text, 500)).toEqual({ ok: true });
  });

  it.each(RESTAURANT_SUBCATEGORIES.map((s) => [s]))('has a restaurant noun for %s', (sub) => {
    const text = templateDescription({
      category: 'restaurants',
      subcategory: sub,
      distanceMeters: 80,
    });
    expect(text.startsWith(RESTAURANT_NOUNS[sub])).toBe(true);
    expect(checkDescription(text, 80)).toEqual({ ok: true });
  });

  it('falls back to "מסעדה" without a cuisine and "מקום" for an unknown category', () => {
    expect(templateDescription({ category: 'restaurants', distanceMeters: 100 })).toBe(
      "מסעדה במרחק 100 מ' מהמלון",
    );
    expect(templateDescription({ category: 'something_new', distanceMeters: 100 })).toBe(
      "מקום במרחק 100 מ' מהמלון",
    );
  });

  it('formats distance like the cards: meters under 1 km, km with one decimal (no .0)', () => {
    expect(formatDistanceHe(0)).toBe("0 מ'");
    expect(formatDistanceHe(361.6)).toBe("362 מ'");
    expect(formatDistanceHe(999.4)).toBe("999 מ'");
    expect(formatDistanceHe(999.6)).toBe('1 ק"מ');
    expect(formatDistanceHe(1000)).toBe('1 ק"מ');
    expect(formatDistanceHe(1234)).toBe('1.2 ק"מ');
    expect(formatDistanceHe(2950)).toBe('3 ק"מ');
    expect(formatDistanceHe(10_000)).toBe('10 ק"מ');
  });
});
