import { dedupePlaces, normalizePlaceName } from '../src/places/dedupe';
import { offsetMeters } from '../src/places/geo';
import type { Place } from '../src/places/place.types';

const CENTER = { lat: 32.0636, lng: 34.7757 };

const place = (id: string, name: string, north: number): Place => ({
  id,
  name,
  category: 'coffee_and_cafes',
  ...offsetMeters(CENTER, north, 0),
  distanceMeters: Math.abs(north),
  source: 'google',
  verified: true,
});

describe('normalizePlaceName (unit)', () => {
  it.each([
    ['Café  Louvre!', 'cafe louvre'],
    ['  CAFE-LOUVRE ', 'cafe louvre'],
    ["Joe's Bar & Grill", 'joe s bar grill'],
    ['Kafé Étoile', 'kafe etoile'],
    ['קפה  לנדוור', 'קפה לנדוור'],
  ])('%p -> %p', (input, expected) => {
    expect(normalizePlaceName(input)).toBe(expected);
  });
});

describe('dedupePlaces (unit)', () => {
  it('merges same normalized name within 50 m, keeping the first', () => {
    const out = dedupePlaces([place('a', 'Café Louvre', 0), place('b', 'cafe louvre!', 40)]);
    expect(out.map((p) => p.id)).toEqual(['a']);
  });

  it('keeps both at just over 50 m', () => {
    const out = dedupePlaces([place('a', 'Cafe', 0), place('b', 'Cafe', 55)]);
    expect(out.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('keeps different names at the same spot', () => {
    const out = dedupePlaces([place('a', 'Cafe One', 0), place('b', 'Cafe Two', 0)]);
    expect(out).toHaveLength(2);
  });

  it('removes several copies and keeps the order of the rest', () => {
    const out = dedupePlaces([
      place('a', 'Alpha', 0),
      place('b', 'Beta', 10),
      place('a2', 'ALPHA', 20),
      place('a3', 'alpha.', 30),
      place('c', 'Gamma', 40),
    ]);
    expect(out.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('returns [] for []', () => {
    expect(dedupePlaces([])).toEqual([]);
  });
});
