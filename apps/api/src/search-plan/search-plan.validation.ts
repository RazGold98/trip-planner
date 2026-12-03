import type { PlanQuery } from '../places/place.types';
import { normalizeInterests, TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';

export const MAX_QUERIES_PER_INTEREST = 3;
export const MAX_QUERIES_TOTAL = 12;
export const MAX_QUERY_LENGTH = 80;

const URL_LIKE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|org|net|io|co|info|html?)\b)/i;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** "Bars & Cocktails" / "bars_and_cocktails" / "fine_dining" -> a current interest id, or null. */
export function toInterest(value: unknown): TripInterest | null {
  if (typeof value !== 'string') return null;
  const id = value
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[\s-]+/g, '_');
  if (!id) return null;
  const [current] = normalizeInterests([id]);
  return (TRIP_INTERESTS as readonly string[]).includes(current) ? (current as TripInterest) : null;
}

/**
 * Keeps only valid queries from the model's answer: an object {queries: [...]} or a
 * bare array of {interest, query}. Each query is trimmed (inner spaces collapsed),
 * non-empty, at most 80 characters, not a URL, not a duplicate (case-insensitive),
 * for one of `allowed` interests; at most 3 per interest and 12 in total. Invalid
 * items are dropped. Returns null when nothing valid remains (a failure).
 */
export function validateSearchPlan(
  raw: unknown,
  allowed: readonly TripInterest[],
): PlanQuery[] | null {
  const items = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { queries?: unknown }).queries)
      ? (raw as { queries: unknown[] }).queries
      : null;
  if (!items) return null;

  const allowedSet = new Set(allowed);
  const seen = new Set<string>();
  const perInterest = new Map<TripInterest, number>();
  const out: PlanQuery[] = [];

  for (const item of items) {
    if (out.length >= MAX_QUERIES_TOTAL) break;
    if (!item || typeof item !== 'object') continue;
    const interest = toInterest((item as { interest?: unknown }).interest);
    const rawQuery = (item as { query?: unknown }).query;
    if (!interest || !allowedSet.has(interest) || typeof rawQuery !== 'string') continue;

    const query = rawQuery.replace(/\s+/g, ' ').trim();
    if (!query || query.length > MAX_QUERY_LENGTH) continue;
    if (URL_LIKE.test(query) || CONTROL_CHARS.test(rawQuery)) continue;
    if (!/\p{L}/u.test(query)) continue;

    const key = query.toLocaleLowerCase();
    if (seen.has(key)) continue;
    const count = perInterest.get(interest) ?? 0;
    if (count >= MAX_QUERIES_PER_INTEREST) continue;

    seen.add(key);
    perInterest.set(interest, count + 1);
    out.push({ interest, query });
  }
  return out.length > 0 ? out : null;
}
