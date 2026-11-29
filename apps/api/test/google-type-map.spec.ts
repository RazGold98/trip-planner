import {
  categoryFor,
  categoryForPrimaryType,
  EXTRA_ACCEPTED_PRIMARY_TYPES,
  GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST,
  GOOGLE_SEARCH_TYPES_BY_INTEREST,
  googleTypesFor,
} from '../src/places/google-type-map';
import { TRIP_INTERESTS } from '../src/trips/trip-options';

describe('google-type-map (unit)', () => {
  describe('search types (sent to Google)', () => {
    it('has an entry for every trip interest', () => {
      expect(Object.keys(GOOGLE_SEARCH_TYPES_BY_INTEREST).sort()).toEqual(
        [...TRIP_INTERESTS].sort(),
      );
    });

    it('maps the main interests to the expected Google types', () => {
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.museums).toContain('museum');
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.art_galleries).toContain('art_gallery');
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.nightlife).toContain('night_club');
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.bars_and_cocktails).toContain('bar');
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.beaches).toEqual(['beach']);
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.hiking).toEqual(['hiking_area']);
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.coffee_and_cafes).toContain('cafe');
    });

    it('searches photography with tourist_attraction', () => {
      expect(GOOGLE_SEARCH_TYPES_BY_INTEREST.photography).toEqual(['tourist_attraction']);
      expect(googleTypesFor(['photography'])).toEqual(['tourist_attraction']);
    });

    it('every interest now has at least one search type', () => {
      for (const interest of TRIP_INTERESTS) {
        expect(GOOGLE_SEARCH_TYPES_BY_INTEREST[interest].length).toBeGreaterThan(0);
      }
    });

    it('never uses Table B or made-up types', () => {
      const all = [
        ...googleTypesFor(TRIP_INTERESTS),
        ...Object.values(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST).flat(),
      ];
      for (const notAllowed of ['place_of_worship', 'landmark', 'street_food', 'theme_park']) {
        expect(all).not.toContain(notAllowed);
      }
      for (const type of all) {
        expect(type).toMatch(/^[a-z]+(_[a-z]+)*$/);
      }
    });

    it('googleTypesFor returns unique types in order', () => {
      expect(googleTypesFor(['clubs', 'nightlife'])).toEqual([
        'night_club',
        'dance_hall',
        'karaoke',
      ]);
      expect(googleTypesFor([])).toEqual([]);
    });
  });

  describe('accepted primary types (classification)', () => {
    it('has an entry for every trip interest, each a superset of its search types', () => {
      expect(Object.keys(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST).sort()).toEqual(
        [...TRIP_INTERESTS].sort(),
      );
      for (const interest of TRIP_INTERESTS) {
        expect(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST[interest]).toEqual(
          expect.arrayContaining([...GOOGLE_SEARCH_TYPES_BY_INTEREST[interest]]),
        );
      }
    });

    it('has no duplicates within an interest', () => {
      for (const types of Object.values(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST)) {
        expect(new Set(types).size).toBe(types.length);
      }
    });

    it.each([
      ['bars_and_cocktails', ['irish_pub', 'pub', 'bar_and_grill', 'brewpub', 'beer_garden']],
      ['nightlife', ['live_music_venue']],
      ['live_music', ['live_music_venue', 'concert_hall']],
      ['history_sites', ['city_hall', 'cemetery', 'historical_landmark', 'monument']],
      ['scenic_views', ['tourist_attraction']],
      ['photography', ['tourist_attraction']],
      ['coffee_and_cafes', ['bakery', 'bistro', 'breakfast_restaurant']],
      ['street_food', ['fast_food_restaurant', 'deli', 'sandwich_shop']],
    ] as const)('%s accepts %p', (interest, types) => {
      expect(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST[interest]).toEqual(
        expect.arrayContaining([...types]),
      );
      for (const type of types) {
        expect(categoryForPrimaryType(type, [interest])).toBe(interest);
      }
    });

    it('never accepts restaurant, hotel, ice_cream_shop or art_gallery for the widened interests', () => {
      const widened = [
        'bars_and_cocktails',
        'nightlife',
        'live_music',
        'history_sites',
        'scenic_views',
        'photography',
        'coffee_and_cafes',
        'street_food',
      ] as const;
      for (const interest of widened) {
        for (const banned of ['restaurant', 'hotel', 'ice_cream_shop', 'art_gallery']) {
          expect(GOOGLE_ACCEPTED_PRIMARY_TYPES_BY_INTEREST[interest]).not.toContain(banned);
        }
      }
      for (const banned of ['restaurant', 'hotel', 'ice_cream_shop']) {
        expect(Object.values(EXTRA_ACCEPTED_PRIMARY_TYPES).flat()).not.toContain(banned);
      }
    });

    it('does not send the extra accepted types (they only widen classification)', () => {
      expect(googleTypesFor(['bars_and_cocktails'])).not.toContain('irish_pub');
      expect(googleTypesFor(['coffee_and_cafes'])).not.toContain('bakery');
      expect(googleTypesFor(['history_sites'])).not.toContain('city_hall');
    });
  });

  it('categoryForPrimaryType picks the first requested interest that accepts it', () => {
    expect(categoryForPrimaryType('cafe', ['street_food', 'coffee_and_cafes'])).toBe(
      'coffee_and_cafes',
    );
    expect(categoryForPrimaryType('hotel', ['coffee_and_cafes', 'bars_and_cocktails'])).toBe(
      undefined,
    );
    expect(categoryForPrimaryType('concert_hall', ['coffee_and_cafes'])).toBeUndefined();
    expect(categoryForPrimaryType('concert_hall', ['coffee_and_cafes', 'live_music'])).toBe(
      'live_music',
    );
    expect(categoryForPrimaryType('night_club', ['clubs', 'nightlife'])).toBe('clubs');
    expect(categoryForPrimaryType('pub', ['craft_beer_and_pubs', 'bars_and_cocktails'])).toBe(
      'craft_beer_and_pubs',
    );
    expect(categoryForPrimaryType('pub', ['bars_and_cocktails', 'craft_beer_and_pubs'])).toBe(
      'bars_and_cocktails',
    );
  });

  it('categoryFor (no-primaryType fallback) uses search types only', () => {
    expect(categoryFor(['night_club', 'bar'], ['bars_and_cocktails', 'nightlife'])).toBe(
      'bars_and_cocktails',
    );
    expect(categoryFor(['night_club', 'bar'], ['nightlife', 'bars_and_cocktails'])).toBe(
      'nightlife',
    );
    expect(categoryFor(['irish_pub'], ['bars_and_cocktails'])).toBeUndefined();
    expect(categoryFor(['lodging'], ['museums'])).toBeUndefined();
    expect(categoryFor([], ['museums'])).toBeUndefined();
  });
});
