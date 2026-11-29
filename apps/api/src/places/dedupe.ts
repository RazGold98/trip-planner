import { haversineMeters } from './geo';
import type { Place } from './place.types';

/** Two results this close with the same normalized name are treated as one place. */
export const DUPLICATE_DISTANCE_METERS = 50;

/**
 * Lowercase, accents removed, punctuation and extra spaces dropped:
 * "Café  Louvre!" and "cafe louvre" both become "cafe louvre".
 * Works for non-Latin scripts too (letters and digits of any language are kept).
 */
export function normalizePlaceName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Drops later places that have the same normalized name as an earlier one
 * and sit within DUPLICATE_DISTANCE_METERS of it. Keeps the first copy,
 * so pass the list already sorted (e.g. nearest first). Order is kept.
 */
export function dedupePlaces(places: readonly Place[]): Place[] {
  const kept: Place[] = [];
  const keys: string[] = [];

  for (const place of places) {
    const key = normalizePlaceName(place.name);
    const duplicate = kept.some(
      (other, i) => keys[i] === key && haversineMeters(other, place) <= DUPLICATE_DISTANCE_METERS,
    );
    if (!duplicate) {
      kept.push(place);
      keys.push(key);
    }
  }
  return kept;
}
