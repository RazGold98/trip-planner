import { nameMatchScore, namesMatch, nameTokens } from '../src/place-photos/place-name-match';
import {
  isWikimediaPhotoCategory,
  WIKIMEDIA_PHOTO_CATEGORIES,
} from '../src/place-photos/place-photo-categories';
import { TRIP_INTERESTS } from '../src/trips/trip-options';

describe('place name matcher', () => {
  it('ignores case, accents and punctuation', () => {
    expect(namesMatch('Basilica di Santa Maria Maggiore', 'basílica di santa maría maggiore')).toBe(
      true,
    );
    expect(namesMatch('Musée du Louvre', 'Musee du Louvre')).toBe(true);
    expect(namesMatch("St. Patrick's Cathedral", "St Patrick's Cathedral")).toBe(true);
  });

  it('ignores "The" and other small words', () => {
    expect(namesMatch('The Metropolitan Museum of Art', 'Metropolitan Museum of Art')).toBe(true);
    expect(namesMatch('The High Line', 'High Line')).toBe(true);
    expect(nameTokens('The Museum of the City of New York')).toEqual([
      'museum',
      'city',
      'new',
      'york',
    ]);
  });

  it('treats "St." and "Saint" as the same word', () => {
    expect(namesMatch("Saint Peter's Basilica", "St. Peter's Basilica")).toBe(true);
  });

  it('matches a local-language label', () => {
    expect(namesMatch('Fontana di Trevi', 'Fontana di Trevi')).toBe(true);
    expect(namesMatch('Galleria Borghese', 'Galleria Borghese')).toBe(true);
    expect(namesMatch('Mercado de San Miguel', 'Mercado de San Miguel')).toBe(true);
  });

  it('uses the head of a name with a suffix ("Pantheon, Rome", "Colosseum - Rome")', () => {
    expect(namesMatch('Pantheon, Rome', 'Pantheon')).toBe(true);
    expect(namesMatch('Colosseum - Parco archeologico', 'Colosseum')).toBe(true);
    expect(namesMatch('Castel Sant’Angelo', "Castel Sant'Angelo (museum)")).toBe(true);
  });

  it('does not match near misses', () => {
    expect(namesMatch('Central Park Zoo', 'Central Park')).toBe(false);
    expect(namesMatch('Brooklyn Bridge Park', 'Brooklyn Bridge')).toBe(false);
    expect(namesMatch("St. Peter's Square", "St. Peter's Basilica")).toBe(false);
    expect(namesMatch('Museum of Modern Art', 'Museum of Arts and Design')).toBe(false);
    expect(namesMatch('Piazza Navona', 'Fontana del Moro')).toBe(false);
    expect(namesMatch('Roman Forum', 'Forum of Caesar')).toBe(false);
    expect(namesMatch('The', 'The')).toBe(false);
  });

  it('matches the label variants seen on Wikidata for real places (check script, Dec 2026)', () => {
    expect(namesMatch('Pantheon', 'Panthéon')).toBe(true);
    expect(namesMatch("Campo de' Fiori", 'Campo dei Fiori')).toBe(true);
    expect(namesMatch('The High Line', 'High Line')).toBe(true);
    expect(namesMatch("St. Peter's Basilica", "St. Peter's Basilica")).toBe(true);
    expect(namesMatch('Grand Central Terminal', 'Grand Central Terminal history')).toBe(false);
    expect(namesMatch('Hotel Abruzzi', 'Pantheon')).toBe(false);
  });

  it('scores between 0 and 1', () => {
    expect(nameMatchScore('Colosseum', 'Colosseum')).toBe(1);
    expect(nameMatchScore('Colosseum', 'Pantheon')).toBe(0);
  });
});

describe('Wikimedia photo categories', () => {
  it('tries sights, museums, history, architecture, nature, viewpoints and markets', () => {
    for (const category of [
      'museums',
      'history_sites',
      'architecture',
      'nature',
      'scenic_views',
      'local_markets',
    ]) {
      expect(isWikimediaPhotoCategory(category)).toBe(true);
    }
  });

  it('skips restaurants, cafés, bars, clubs, shops and spas', () => {
    for (const category of [
      'restaurants',
      'street_food',
      'coffee_and_cafes',
      'bars_and_cocktails',
      'craft_beer_and_pubs',
      'nightlife',
      'clubs',
      'shopping',
      'spa_and_wellness',
      'wine_tasting',
    ]) {
      expect(isWikimediaPhotoCategory(category)).toBe(false);
    }
    expect(isWikimediaPhotoCategory('unknown')).toBe(false);
  });

  it('only lists real interests', () => {
    for (const category of WIKIMEDIA_PHOTO_CATEGORIES) expect(TRIP_INTERESTS).toContain(category);
  });
});
