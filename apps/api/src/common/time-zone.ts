import tzLookup from '@photostructure/tz-lookup';

/**
 * The destination's IANA time zone from its coordinates, computed offline (a small
 * built-in map, no network and no Google): ours to store on the trip permanently.
 */

/** "Europe/Amsterdam", "America/Argentina/Buenos_Aires", "Etc/GMT+5" or "UTC". */
const IANA_NAME = /^(?:UTC|[A-Z][A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/;

/** A real IANA zone name that this Node knows (offsets like "+02:00" are refused). */
export function isIanaTimeZone(zone: unknown): zone is string {
  if (typeof zone !== 'string' || !IANA_NAME.test(zone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The zone at a point, or null for bad coordinates or an unknown answer. */
export function zoneAt(lat: unknown, lng: unknown): string | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  try {
    const zone = tzLookup(lat, lng);
    return isIanaTimeZone(zone) ? zone : null;
  } catch {
    return null;
  }
}

/** The trip's zone when it has a valid one, else the fallback (TELEGRAM_DEFAULT_TIMEZONE). */
export function tripTimeZone(
  trip: { destinationTimeZone?: string | null },
  fallback: string,
): string {
  return isIanaTimeZone(trip.destinationTimeZone) ? trip.destinationTimeZone : fallback;
}
