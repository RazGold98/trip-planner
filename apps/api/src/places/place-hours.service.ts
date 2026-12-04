import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { GoogleApiClient } from './google-api.client';
import { PLACE_DETAILS_URL } from './hotel-autocomplete.service';
import { readPlacesConfig } from './places.config';

/**
 * Opening hours of ONE place, on demand (the future schedule screen). Never for lists
 * or in bulk. Place Details with regularOpeningHours is the Enterprise SKU, so it has
 * its own small daily cap (GOOGLE_HOURS_MAX_REQUESTS_PER_DAY) on top of the shared
 * Google cap. Kept in memory for 10 minutes only; nothing is stored in the database.
 */

export const HOURS_FIELD_MASK = 'id,regularOpeningHours,utcOffsetMinutes';
export const HOURS_CACHE_TTL_MS = 10 * 60 * 1000;
const HOURS_CACHE_MAX_ENTRIES = 200;
export const NO_HOURS_MESSAGE = 'אין שעות פתיחה זמינות';

/** One open (or close) moment: day 0 = Sunday. */
export type HoursPoint = { day: number; hour: number; minute: number };
export type HoursPeriod = { open: HoursPoint; close?: HoursPoint };

export type PlaceHours = {
  /** Localized lines, one per day, as Google writes them. */
  weekdayDescriptions: string[];
  periods: HoursPeriod[];
  /** The place's offset from UTC now, in minutes, when known. */
  utcOffsetMinutes?: number;
};

export type PlaceHoursResponse =
  | ({ placeId: string; available: true } & PlaceHours)
  | {
      placeId: string;
      available: false;
      /** DAILY_LIMIT: a cap was reached; NOT_AVAILABLE: no hours (or Google failed). */
      reason: 'DAILY_LIMIT' | 'NOT_AVAILABLE';
      message: string;
    };

export class HoursLimitReachedError extends Error {}

/** Where hours come from (Google, or fake sample hours). The Nest injection token. */
export abstract class PlaceHoursSource {
  /** The place's regular hours, or null when it has none. Throws on limits and upstream errors. */
  abstract getHours(placeId: string): Promise<PlaceHours | null>;
}

/** Fixed sample hours for development and tests (no network). */
export class FakePlaceHoursSource extends PlaceHoursSource {
  readonly calls: string[] = [];

  async getHours(placeId: string): Promise<PlaceHours | null> {
    this.calls.push(placeId);
    if (placeId.startsWith('fake-no-hours')) return null;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    return {
      weekdayDescriptions: days.map((day, i) =>
        i === 6 ? `${day}: Closed` : `${day}: 9:00 AM – 6:00 PM`,
      ),
      periods: [0, 1, 2, 3, 4, 5].map((day) => ({
        open: { day, hour: 9, minute: 0 },
        close: { day, hour: 18, minute: 0 },
      })),
      utcOffsetMinutes: 60,
    };
  }
}

/** In-memory daily count of hours lookups (resets at 00:00 UTC). */
export class HoursQuota {
  private day = '';
  private count = 0;

  constructor(readonly limit: number) {}

  consume(): void {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
    if (this.count >= this.limit) throw new HoursLimitReachedError();
    this.count += 1;
  }

  get used(): number {
    return this.day === new Date().toISOString().slice(0, 10) ? this.count : 0;
  }
}

type GoogleHoursResponse = {
  regularOpeningHours?: {
    weekdayDescriptions?: unknown;
    periods?: { open?: Partial<HoursPoint>; close?: Partial<HoursPoint> }[];
  };
  utcOffsetMinutes?: unknown;
};

/** Place Details (New) for opening hours: its own cap, then the shared Google quota. */
export class GooglePlaceHoursSource extends PlaceHoursSource {
  readonly quota: HoursQuota;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    this.quota = new HoursQuota(readPlacesConfig(config).googleHoursMaxRequestsPerDay);
  }

  async getHours(placeId: string): Promise<PlaceHours | null> {
    this.quota.consume();
    const data = await this.google.request<GoogleHoursResponse>({
      label: 'places:details(hours)',
      url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
      method: 'GET',
      keyIn: 'header',
      query: { languageCode: 'he' },
      fieldMask: HOURS_FIELD_MASK,
    });
    const hours = data.regularOpeningHours;
    const weekdayDescriptions = Array.isArray(hours?.weekdayDescriptions)
      ? hours.weekdayDescriptions.filter((line): line is string => typeof line === 'string')
      : [];
    const periods = (hours?.periods ?? []).flatMap((period) => {
      const open = toPoint(period.open);
      if (!open) return [];
      const close = toPoint(period.close);
      return [close ? { open, close } : { open }];
    });
    if (weekdayDescriptions.length === 0 && periods.length === 0) return null;
    return {
      weekdayDescriptions,
      periods,
      ...(Number.isInteger(data.utcOffsetMinutes)
        ? { utcOffsetMinutes: data.utcOffsetMinutes as number }
        : {}),
    };
  }
}

function toPoint(point: Partial<HoursPoint> | undefined): HoursPoint | null {
  if (!point) return null;
  const { day, hour = 0, minute = 0 } = point;
  if (!Number.isInteger(day) || (day as number) < 0 || (day as number) > 6) return null;
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  return { day: day as number, hour, minute };
}

/** The one entry point: a 10-minute memory cache and a clear answer for every outcome. */
@Injectable()
export class PlaceHoursService {
  private readonly logger = new Logger(PlaceHoursService.name);
  private readonly cache = new Map<string, { expiresAt: number; hours: PlaceHours | null }>();

  constructor(private readonly source: PlaceHoursSource) {}

  async getHours(placeId: string): Promise<PlaceHoursResponse> {
    const cached = this.cache.get(placeId);
    if (cached && cached.expiresAt > Date.now()) return toResponse(placeId, cached.hours);

    let hours: PlaceHours | null;
    try {
      hours = await this.source.getHours(placeId);
    } catch (err) {
      // Limits and failures are not cached: a later call may succeed.
      if (err instanceof HoursLimitReachedError || err instanceof ServiceUnavailableException) {
        return { placeId, available: false, reason: 'DAILY_LIMIT', message: NO_HOURS_MESSAGE };
      }
      this.logger.warn(`opening hours lookup failed (${(err as Error)?.name ?? 'Error'})`);
      return { placeId, available: false, reason: 'NOT_AVAILABLE', message: NO_HOURS_MESSAGE };
    }

    this.remember(placeId, hours);
    return toResponse(placeId, hours);
  }

  private remember(placeId: string, hours: PlaceHours | null): void {
    const now = Date.now();
    for (const [k, entry] of this.cache) if (entry.expiresAt <= now) this.cache.delete(k);
    while (this.cache.size >= HOURS_CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    this.cache.set(placeId, { expiresAt: now + HOURS_CACHE_TTL_MS, hours });
  }
}

function toResponse(placeId: string, hours: PlaceHours | null): PlaceHoursResponse {
  return hours
    ? { placeId, available: true, ...hours }
    : { placeId, available: false, reason: 'NOT_AVAILABLE', message: NO_HOURS_MESSAGE };
}
