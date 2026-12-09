import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CanonicalDestination } from '../src/api/destinations.ts';
import { comboboxKey } from '../src/utils/autocomplete.ts';
import {
  checkDestination,
  DESTINATION_TEXTS,
  destinationTitle,
  hotelSearchCenter,
  isDestinationChange,
  isSearchUnavailable,
  pickedBody,
  searchInput,
} from '../src/utils/destination-form.ts';
import {
  destinationImageParams,
  destinationImageQuery,
  latinCityFromAddress,
} from '../src/utils/destination-image.ts';

const RIO: CanonicalDestination = {
  placeId: 'ChIJrio',
  cityHe: "ריו דה ז'נרו",
  cityEn: 'Rio de Janeiro',
  countryHe: 'ברזיל',
  countryEn: 'Brazil',
  countryCode: 'BR',
  lat: -22.9068,
  lng: -43.1729,
};

describe('comboboxKey', () => {
  const state = (activeIndex: number, open = true, count = 3) => ({ count, activeIndex, open });

  it('moves down and up with wrapping, opening the list', () => {
    assert.deepEqual(comboboxKey('ArrowDown', state(-1, false)), {
      activeIndex: 0,
      open: true,
      handled: true,
    });
    assert.equal(comboboxKey('ArrowDown', state(2)).activeIndex, 0);
    assert.equal(comboboxKey('ArrowUp', state(-1)).activeIndex, 2);
    assert.equal(comboboxKey('ArrowUp', state(0)).activeIndex, 2);
    assert.equal(comboboxKey('ArrowUp', state(2)).activeIndex, 1);
  });

  it('ignores arrows without suggestions', () => {
    assert.equal(comboboxKey('ArrowDown', state(-1, true, 0)).handled, false);
  });

  it('Enter picks the highlighted option instead of submitting; otherwise does nothing', () => {
    assert.deepEqual(comboboxKey('Enter', state(1)), {
      activeIndex: -1,
      open: false,
      pick: 1,
      handled: true,
    });
    assert.equal(comboboxKey('Enter', state(-1)).handled, false);
    assert.equal(comboboxKey('Enter', state(1, false)).handled, false);
  });

  it('Escape closes an open list only', () => {
    assert.deepEqual(comboboxKey('Escape', state(1)), {
      activeIndex: -1,
      open: false,
      handled: true,
    });
    assert.equal(comboboxKey('Escape', state(-1, false)).handled, false);
    assert.equal(comboboxKey('a', state(1)).handled, false);
  });
});

describe('checkDestination (trip form)', () => {
  const base = { text: '', country: '', picked: null, fallback: false };

  it('requires a city picked from the list', () => {
    assert.deepEqual(checkDestination({ ...base, text: 'ריו דה זנרו', country: 'ברזיל' }), {
      ok: false,
      message: DESTINATION_TEXTS.pickRequired,
    });
    assert.equal(checkDestination(base).ok, false);
  });

  it('sends the canonical fields and the Hebrew names for a picked city', () => {
    const check = checkDestination({ ...base, text: "ריו דה ז'נרו", picked: RIO });
    assert.deepEqual(check, {
      ok: true,
      mode: 'picked',
      body: {
        destinationCity: "ריו דה ז'נרו",
        destinationCountry: 'ברזיל',
        destinationPlaceId: 'ChIJrio',
        destinationCityHe: "ריו דה ז'נרו",
        destinationCountryHe: 'ברזיל',
        destinationCityEn: 'Rio de Janeiro',
        destinationCountryEn: 'Brazil',
        destinationCountryCode: 'BR',
        destinationLat: -22.9068,
        destinationLng: -43.1729,
      },
    });
  });

  it('leaves out English names Google did not give', () => {
    const body = pickedBody({
      ...RIO,
      cityEn: undefined,
      countryEn: undefined,
      countryCode: undefined,
    });
    assert.equal('destinationCityEn' in body, false);
    assert.equal('destinationCountryCode' in body, false);
  });

  it('accepts a typed city and country only when the search is unavailable', () => {
    assert.deepEqual(
      checkDestination({ ...base, text: ' ריו ', country: ' ברזיל ', fallback: true }),
      { ok: true, mode: 'free', body: { destinationCity: 'ריו', destinationCountry: 'ברזיל' } },
    );
    assert.deepEqual(checkDestination({ ...base, text: 'ריו', fallback: true }), {
      ok: false,
      message: DESTINATION_TEXTS.countryRequired,
    });
  });

  it('editing: an untouched destination (old or canonical trip) is kept as is', () => {
    const initial = { destinationCity: 'רומא', destinationCountry: 'איטליה' };
    assert.deepEqual(checkDestination({ ...base, text: ' רומא ', initial }), {
      ok: true,
      mode: 'unchanged',
    });
    // Changed text must be picked again.
    assert.equal(checkDestination({ ...base, text: 'רומ', initial }).ok, false);
    // Or picked: the new city wins.
    const picked = checkDestination({ ...base, text: "ריו דה ז'נרו", picked: RIO, initial });
    assert.equal(picked.ok && picked.mode, 'picked');
  });
});

describe('destination helpers', () => {
  it('isSearchUnavailable: cap, Google down and network errors, but not 429 or 400', () => {
    assert.equal(isSearchUnavailable({ status: 503 }), true);
    assert.equal(isSearchUnavailable({ status: 502 }), true);
    assert.equal(isSearchUnavailable({ status: 504 }), true);
    assert.equal(isSearchUnavailable(new TypeError('Failed to fetch')), true);
    assert.equal(isSearchUnavailable({ status: 429 }), false);
    assert.equal(isSearchUnavailable({ status: 400 }), false);
  });

  it('searchInput: trims, collapses spaces, 2..80 characters', () => {
    assert.equal(searchInput('  ריו   דה '), 'ריו דה');
    assert.equal(searchInput(' ר '), null);
    assert.equal(searchInput('א'.repeat(81)), null);
  });

  it('destinationTitle prefers the canonical Hebrew names', () => {
    assert.deepEqual(
      destinationTitle({
        destinationCity: 'ריו דה זנרו',
        destinationCountry: 'ברזיל',
        destinationCityHe: "ריו דה ז'נרו",
        destinationCountryHe: 'ברזיל',
      }),
      { city: "ריו דה ז'נרו", country: 'ברזיל' },
    );
    assert.deepEqual(destinationTitle({ destinationCity: 'רומא', destinationCountry: 'איטליה' }), {
      city: 'רומא',
      country: 'איטליה',
    });
  });
});

describe('latinCityFromAddress (old trips, stored data only)', () => {
  it('finds the Latin city in English hotel addresses', () => {
    assert.equal(
      latinCityFromAddress(
        'Av. Atlântica 1702 - Copacabana, Rio de Janeiro - RJ, 22021-001, Brazil',
      ),
      'Rio de Janeiro',
    );
    assert.equal(latinCityFromAddress('Via Nazionale 22, 00184 Roma RM, Italy'), 'Roma');
    assert.equal(latinCityFromAddress('Váci u. 10, Budapest, 1052, Hungary'), 'Budapest');
  });

  it('gives nothing for Hebrew or one-part addresses', () => {
    assert.equal(latinCityFromAddress('שדרות אטלנטיקה 1702, ריו דה ז׳נרו, ברזיל'), undefined);
    assert.equal(latinCityFromAddress('Copacabana'), undefined);
    assert.equal(latinCityFromAddress(undefined), undefined);
  });
});

describe('destinationImageParams / destinationImageQuery', () => {
  const ID = '6750a1b2c3d4e5f6a7b8c9d0';

  it('a canonical trip sends the English names, the coordinates and the trip id', () => {
    const params = destinationImageParams({
      _id: ID,
      destinationCity: "ריו דה ז'נרו",
      destinationCountry: 'ברזיל',
      destinationCityEn: 'Rio de Janeiro',
      destinationCountryEn: 'Brazil',
      destinationLat: -22.9068,
      destinationLng: -43.1729,
    });
    assert.deepEqual(params, {
      city: "ריו דה ז'נרו",
      country: 'ברזיל',
      cityEn: 'Rio de Janeiro',
      countryEn: 'Brazil',
      lat: -22.9068,
      lng: -43.1729,
      tripId: ID,
    });
    const query = destinationImageQuery(params!);
    assert.deepEqual(
      [...new URLSearchParams(query).keys()],
      ['city', 'country', 'cityEn', 'countryEn', 'lat', 'lng', 'tripId'],
    );
    assert.equal(new URLSearchParams(query).get('city'), "ריו דה ז'נרו");
    assert.equal(new URLSearchParams(query).get('lat'), '-22.9068');
  });

  it('an old trip derives the Latin city from the hotel address and sends its id', () => {
    const params = destinationImageParams({
      _id: ID,
      destinationCity: 'ריו דה זנרו',
      destinationCountry: 'ברזיל',
      hotelAddress: 'Av. Atlântica 1702, Rio de Janeiro - RJ, Brazil',
    });
    assert.deepEqual(params, {
      city: 'ריו דה זנרו',
      country: 'ברזיל',
      cityEn: 'Rio de Janeiro',
      tripId: ID,
    });
  });

  it('drops bad extras: control characters, long text, a half or out-of-range pair, a bad id', () => {
    const params = destinationImageParams({
      _id: 'nope',
      destinationCity: ' Ber\u0000lin ',
      destinationCountry: 'x'.repeat(150),
      destinationCityEn: 'berlin',
      destinationLat: 95,
      destinationLng: 13,
    });
    assert.deepEqual(params, { city: 'Berlin', country: 'x'.repeat(100) });
    assert.equal(
      destinationImageParams({ destinationCity: 'A', destinationCountry: '', destinationLat: 1 })
        ?.lat,
      undefined,
    );
    assert.equal(destinationImageParams({ destinationCity: '  ', destinationCountry: 'X' }), null);
  });
});

describe('hotelSearchCenter', () => {
  it("is the picked city's center", () => {
    assert.deepEqual(hotelSearchCenter({ picked: RIO, unchanged: false }), {
      lat: RIO.lat,
      lng: RIO.lng,
    });
  });

  it('is the stored center when the edit form keeps the destination', () => {
    const stored = { destinationLat: 52.37, destinationLng: 4.9 };
    assert.deepEqual(hotelSearchCenter({ picked: null, unchanged: true, stored }), {
      lat: 52.37,
      lng: 4.9,
    });
  });

  it('is null without coordinates (old trip, typed city, city being edited)', () => {
    assert.equal(hotelSearchCenter({ picked: null, unchanged: true, stored: {} }), null);
    assert.equal(hotelSearchCenter({ picked: null, unchanged: false }), null);
    const stored = { destinationLat: 52.37, destinationLng: 4.9 };
    assert.equal(hotelSearchCenter({ picked: null, unchanged: false, stored }), null);
  });
});

describe('isDestinationChange', () => {
  it('is a change only from a known, different city', () => {
    assert.equal(isDestinationChange('ChIJams', 'ChIJtlv'), true);
    assert.equal(isDestinationChange('ChIJams', 'ChIJams'), false);
    assert.equal(isDestinationChange(undefined, 'ChIJams'), false);
  });
});
