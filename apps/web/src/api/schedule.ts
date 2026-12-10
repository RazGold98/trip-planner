import { apiRequest } from './request';
import type { Place } from './trips';
import type { BuildStats } from '../utils/build-schedule';
import type { ScheduleEntry } from '../utils/schedule';

/** One stored item; `place` is filled by the server when it still has the place in memory. */
export type ScheduleItemResponse = ScheduleEntry & { itemId: string; place?: Place };

export type ScheduleResponse = {
  version: number;
  days: number;
  items: ScheduleItemResponse[];
  /** Place ids the server has no data for now (the page restores them). */
  unresolved: string[];
  /** Items on days no longer in the trip (removed on the next save). */
  droppedCount: number;
};

/** unavailable: the place is gone. lookupFailed: no answer this time (ask again later). */
export type ResolveResult =
  | { placeId: string; place: Place }
  | { placeId: string; unavailable: true }
  | { placeId: string; lookupFailed: true };

export function getSchedule(token: string, tripId: string, options: { signal?: AbortSignal } = {}) {
  return apiRequest<ScheduleResponse>(`/trips/${encodeURIComponent(tripId)}/schedule`, {
    token,
    signal: options.signal,
  });
}

/** Saves the whole schedule. A 409 throws ApiError whose `data.schedule` is the current one. */
export function saveSchedule(
  token: string,
  tripId: string,
  body: { version: number; items: Omit<ScheduleEntry, never>[] },
) {
  return apiRequest<ScheduleResponse>(`/trips/${encodeURIComponent(tripId)}/schedule`, {
    token,
    method: 'PUT',
    body,
    // The last save may run while the page closes.
    keepalive: true,
  });
}

/** The 409 body's current schedule, when it is there. */
export function conflictSchedule(data: unknown): ScheduleResponse | undefined {
  if (!data || typeof data !== 'object' || !('schedule' in data)) return undefined;
  const schedule = (data as { schedule: unknown }).schedule;
  return schedule &&
    typeof schedule === 'object' &&
    Array.isArray((schedule as ScheduleResponse).items)
    ? (schedule as ScheduleResponse)
    : undefined;
}

/** One item of a built schedule (the server's item shape; not saved yet). */
export type GeneratedItem = {
  itemId: string;
  kind: 'place' | 'block';
  placeId?: string;
  blockType?: string;
  title?: string;
  dayIndex: number;
  order: number;
  time: string;
};

export type GenerateResponse = {
  items: GeneratedItem[];
  seed: number;
  stats: BuildStats;
  /** Card data for the chosen places. */
  places: Place[];
};

/** "בנה לי לוז": a full schedule from the bank. Saves nothing (apply it with saveSchedule). */
export function generateSchedule(
  token: string,
  tripId: string,
  body: { seed?: number; excludePlaceIds?: string[] },
  options: { signal?: AbortSignal } = {},
) {
  return apiRequest<GenerateResponse>(`/trips/${encodeURIComponent(tripId)}/schedule/generate`, {
    token,
    method: 'POST',
    body,
    signal: options.signal,
  });
}

/** Names and details for scheduled places (at most 10 ids per call). */
export function resolvePlaces(token: string, tripId: string, placeIds: string[]) {
  return apiRequest<{ results: ResolveResult[] }>(
    `/trips/${encodeURIComponent(tripId)}/places/resolve`,
    { token, method: 'POST', body: { placeIds } },
  );
}
