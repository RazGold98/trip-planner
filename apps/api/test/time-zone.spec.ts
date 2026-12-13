import { isIanaTimeZone, tripTimeZone, zoneAt } from '../src/common/time-zone';

/** The offline coordinates-to-zone lookup (no network). */
describe('zoneAt', () => {
  it.each([
    ['Amsterdam', 52.3676, 4.9041, 'Europe/Amsterdam'],
    ['Tel Aviv', 32.0853, 34.7818, 'Asia/Jerusalem'],
    ['New York', 40.7128, -74.006, 'America/New_York'],
    ['Tokyo', 35.6762, 139.6503, 'Asia/Tokyo'],
    // Coastal and border points.
    ['Miami Beach (coast)', 25.7907, -80.13, 'America/New_York'],
    ['Monaco (coast, next to France)', 43.7384, 7.4246, 'Europe/Monaco'],
    ['Basel (Swiss border with France and Germany)', 47.5596, 7.5886, 'Europe/Zurich'],
  ])('%s', (_name, lat, lng, zone) => {
    expect(zoneAt(lat, lng)).toBe(zone);
  });

  it('the open sea gets a fixed-offset zone, still valid', () => {
    const zone = zoneAt(0, -140);
    expect(zone).toMatch(/^Etc\/GMT[+-]\d+$/);
    expect(isIanaTimeZone(zone)).toBe(true);
  });

  it('bad coordinates give null, never a throw', () => {
    expect(zoneAt(91, 0)).toBeNull();
    expect(zoneAt(0, 181)).toBeNull();
    expect(zoneAt(Number.NaN, 0)).toBeNull();
    expect(zoneAt(undefined, undefined)).toBeNull();
    expect(zoneAt('52', '4')).toBeNull();
  });
});

describe('isIanaTimeZone', () => {
  it('accepts real IANA zones', () => {
    for (const zone of ['Europe/Amsterdam', 'America/Argentina/Buenos_Aires', 'UTC', 'Etc/GMT+5']) {
      expect(isIanaTimeZone(zone)).toBe(true);
    }
  });

  it('refuses made-up zones, offsets, abbreviations and non-strings', () => {
    for (const zone of [
      'Mars/Olympus_Mons',
      'Europe/Nowhere',
      '+02:00',
      'EST',
      '',
      ' ',
      42,
      null,
    ]) {
      expect(isIanaTimeZone(zone)).toBe(false);
    }
  });
});

describe('tripTimeZone', () => {
  it("the trip's zone, or the default for an old trip (none, or not valid)", () => {
    expect(tripTimeZone({ destinationTimeZone: 'Asia/Tokyo' }, 'Asia/Jerusalem')).toBe(
      'Asia/Tokyo',
    );
    expect(tripTimeZone({}, 'Asia/Jerusalem')).toBe('Asia/Jerusalem');
    expect(tripTimeZone({ destinationTimeZone: null }, 'Asia/Jerusalem')).toBe('Asia/Jerusalem');
    expect(tripTimeZone({ destinationTimeZone: 'Bad/Zone' }, 'Asia/Jerusalem')).toBe(
      'Asia/Jerusalem',
    );
  });
});
