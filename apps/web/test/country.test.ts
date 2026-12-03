import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countryCodeForTrip,
  countryCodeFromName,
  normalizeCountryName,
} from '../src/utils/country.ts';

/** Run with: npm test -w @trip-planner/web (Node's built-in test runner, no extra packages). */

const CASES: [string, string][] = [
  // Germany: used to resolve to DD (East Germany, a retired code with no flag)
  ['גרמניה', 'DE'],
  ['Germany', 'DE'],
  ['germany', 'DE'],
  [' Germany ', 'DE'],
  ['Deutschland', 'DE'],
  ['Federal Republic of Germany', 'DE'],
  ['גרמניה.', 'DE'],
  // United States
  ['ארצות הברית', 'US'],
  ['United States', 'US'],
  ['USA', 'US'],
  ['ארה"ב', 'US'],
  ['ארה״ב', 'US'],
  ['U.S.', 'US'],
  ['U.S.A.', 'US'],
  ['America', 'US'],
  // United Kingdom
  ['בריטניה', 'GB'],
  ['אנגליה', 'GB'],
  ['United Kingdom', 'GB'],
  ['UK', 'GB'],
  ['Britain', 'GB'],
  ['England', 'GB'],
  ['Scotland', 'GB'],
  // Others
  ['צרפת', 'FR'],
  ['France', 'FR'],
  ['איטליה', 'IT'],
  ['ספרד', 'ES'],
  ['España', 'ES'],
  ['יוון', 'GR'],
  ['תאילנד', 'TH'],
  ['יפן', 'JP'],
  ['הולנד', 'NL'],
  ['Netherlands', 'NL'],
  ['Holland', 'NL'],
  ["צ'כיה", 'CZ'],
  ['צ׳כיה', 'CZ'],
  ['Czech Republic', 'CZ'],
  ['Czechia', 'CZ'],
  ['טורקיה', 'TR'],
  ['Türkiye', 'TR'],
  ['Turkey', 'TR'],
  ['איחוד האמירויות', 'AE'],
  ['UAE', 'AE'],
  ['ישראל', 'IL'],
  ['South Korea', 'KR'],
  // Retired codes that used to win over the current one
  ['Vietnam', 'VN'],
  ['וייטנאם', 'VN'],
  ['Myanmar', 'MM'],
  ['Yemen', 'YE'],
  ['Serbia', 'RS'],
  ['Zimbabwe', 'ZW'],
  // Other languages
  ['Allemagne', 'DE'],
  ['Alemania', 'DE'],
  ['Germania', 'DE'],
  ['Германия', 'DE'],
  ['ألمانيا', 'DE'],
  // Bidi marks pasted with Hebrew text
  ['‏גרמניה‏', 'DE'],
];

describe('countryCodeFromName', () => {
  for (const [name, code] of CASES) {
    it(`${JSON.stringify(name)} -> ${code}`, () => {
      assert.equal(countryCodeFromName(name), code);
    });
  }

  it('returns undefined for unknown names, cities and empty input', () => {
    for (const name of ['Narnia', '', '   ', 'פריז', 'Berlin', 'Unknown Region']) {
      assert.equal(countryCodeFromName(name), undefined, name);
    }
  });
});

describe('countryCodeForTrip (fallbacks)', () => {
  it('uses destinationCountry first', () => {
    assert.equal(
      countryCodeForTrip({
        destinationCountry: 'Germany',
        hotelAddress: 'Main St 1, Paris, France',
      }),
      'DE',
    );
  });

  it('falls back to the last part of the hotel address', () => {
    assert.equal(
      countryCodeForTrip({
        destinationCountry: 'Bundesrepublik',
        destinationCity: 'Berlin',
        hotelAddress: 'Unter den Linden 77, 10117 Berlin, גרמניה',
      }),
      'DE',
    );
    assert.equal(
      countryCodeForTrip({
        destinationCountry: '',
        hotelAddress: 'Rua Augusta 1, Lisbon, Portugal',
      }),
      'PT',
    );
  });

  it('falls back to the last part of the city when it has a comma', () => {
    assert.equal(
      countryCodeForTrip({ destinationCountry: '?', destinationCity: 'Kyoto, Japan' }),
      'JP',
    );
  });

  it('does not treat a whole address without a comma as a country', () => {
    assert.equal(
      countryCodeForTrip({ destinationCountry: 'x', hotelAddress: 'Germany' }),
      undefined,
    );
  });

  it('returns undefined when nothing matches', () => {
    assert.equal(
      countryCodeForTrip({ destinationCountry: 'Narnia', destinationCity: 'Cair Paravel' }),
      undefined,
    );
  });
});

describe('normalizeCountryName', () => {
  it('drops accents, quotes, geresh, punctuation and extra spaces', () => {
    assert.equal(normalizeCountryName('  Côte d’Ivoire. '), 'cote divoire');
    assert.equal(normalizeCountryName('צ׳כיה'), 'צכיה');
    assert.equal(normalizeCountryName('ארה"ב'), 'ארהב');
    assert.equal(normalizeCountryName('Guinea-Bissau'), 'guinea bissau');
  });
});
