import { haversineMeters, offsetMeters } from '../src/places/geo';

describe('haversineMeters (unit)', () => {
  it('returns 0 for the same point', () => {
    const rome = { lat: 41.9028, lng: 12.4964 };
    expect(haversineMeters(rome, rome)).toBe(0);
  });

  it('returns about 111.2 km for one degree of latitude', () => {
    // 1 degree on a sphere of radius 6,371,008.8 m = 111,195 m.
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeCloseTo(111_195, -1);
  });

  it('returns about 343.5 km between London and Paris', () => {
    const london = { lat: 51.5074, lng: -0.1278 };
    const paris = { lat: 48.8566, lng: 2.3522 };
    const km = haversineMeters(london, paris) / 1000;
    expect(km).toBeGreaterThan(343);
    expect(km).toBeLessThan(344);
  });

  it('is symmetric (A to B equals B to A)', () => {
    const a = { lat: 41.9, lng: 12.5 };
    const b = { lat: 45.46, lng: 9.19 };
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });
});

describe('offsetMeters (unit)', () => {
  it('moves a point by roughly the requested distance', () => {
    const origin = { lat: 41.9028, lng: 12.4964 };
    expect(haversineMeters(origin, offsetMeters(origin, 1000, 0))).toBeCloseTo(1000, -1);
    expect(haversineMeters(origin, offsetMeters(origin, 0, 1000))).toBeCloseTo(1000, -1);
  });
});
