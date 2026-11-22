export type LatLng = { lat: number; lng: number };

/** Mean Earth radius in meters (IUGG). */
const EARTH_RADIUS_METERS = 6_371_008.8;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Haversine formula: the great-circle ("as the crow flies") distance between
 * two points on a sphere, from their latitude/longitude. It treats the Earth
 * as a perfect sphere, so it can be off by up to ~0.5%, which is fine for
 * "what is near my hotel". It is NOT walking or driving distance.
 */
export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Moves a point by a number of meters north (+) / south (-) and east (+) / west (-).
 * Approximate (flat-earth) and only meant for short distances, e.g. fake data.
 */
export function offsetMeters(origin: LatLng, northMeters: number, eastMeters: number): LatLng {
  const metersPerDegreeLat = (Math.PI / 180) * EARTH_RADIUS_METERS;
  const metersPerDegreeLng = metersPerDegreeLat * Math.cos(toRadians(origin.lat));
  return {
    lat: origin.lat + northMeters / metersPerDegreeLat,
    lng: origin.lng + eastMeters / metersPerDegreeLng,
  };
}
