import { randomInt } from 'node:crypto';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { templateDescription } from '../descriptions/template-description';
import { PlaceDetailsService } from '../places/place-details.service';
import type { Place } from '../places/place.types';
import { tripDayCount } from '../schedule/trip-days';
import { TripBankService } from '../trips/trip-bank.service';
import type { TripDocument } from '../trips/trip.schema';
import { type GenerateScheduleDto, MAX_SEED } from './dto/generate-schedule.dto';
import { type GeneratedItem, generateSchedule, type GeneratorStats } from './schedule-generator';

/** The bank's default radius and size (the same as the web's first load: same cache). */
export const GENERATE_RADIUS_METERS = 3000;
export const GENERATE_PLACES_LIMIT = 200;
/** Fewer usable places than this: no schedule (422 NOT_ENOUGH_PLACES). */
export const MIN_USABLE_PLACES = 3;
/** POST /schedule/generate: per user, per minute. */
export const GENERATE_RATE_LIMIT_PER_MINUTE = 20;

const DAY_MS = 24 * 60 * 60 * 1000;

export type GenerateResponse = {
  items: GeneratedItem[];
  seed: number;
  stats: GeneratorStats;
  /** The chosen places' card data (as GET /places sends it), so the page can name them. */
  places: Place[];
};

/** "YYYY-MM-DD" for every trip day (trip dates are stored as midnight UTC). */
export function tripDates(startDate: Date, endDate: Date): string[] {
  const days = tripDayCount(startDate, endDate);
  const start = Date.UTC(
    startDate.getUTCFullYear(),
    startDate.getUTCMonth(),
    startDate.getUTCDate(),
  );
  return Array.from({ length: days }, (_, i) =>
    new Date(start + i * DAY_MS).toISOString().slice(0, 10),
  );
}

/**
 * "בנה לי לוז": loads the bank (cached searches, a stored search plan only: no LLM), and
 * builds a schedule with the deterministic generator. Saves nothing: the page applies the
 * result with PUT /schedule (one save path, with its version check).
 */
@Injectable()
export class ScheduleGeneratorService {
  constructor(
    private readonly bank: TripBankService,
    private readonly details: PlaceDetailsService,
  ) {}

  async generate(trip: TripDocument, dto: GenerateScheduleDto): Promise<GenerateResponse> {
    const { places, origin } = await this.bank.load(trip, {
      radiusMeters: GENERATE_RADIUS_METERS,
      limit: GENERATE_PLACES_LIMIT,
      storedPlanOnly: true,
    });
    const usable = places.filter(
      (place) => !place.nameUnavailable && Number.isFinite(place.lat) && Number.isFinite(place.lng),
    );
    if (usable.length < MIN_USABLE_PLACES) {
      throw new UnprocessableEntityException({
        statusCode: 422,
        code: 'NOT_ENOUGH_PLACES',
        message: `The bank needs at least ${MIN_USABLE_PLACES} places to build a schedule`,
      });
    }

    const seed = dto.seed ?? randomInt(0, MAX_SEED);
    const { items, stats } = generateSchedule({
      dates: tripDates(trip.startDate, trip.endDate),
      arrivalTime: trip.arrivalTime,
      departureTime: trip.departureTime,
      hotel: origin,
      interests: trip.interests ?? [],
      seed,
      excludePlaceIds: dto.excludePlaceIds,
      places: usable.map((place) => ({
        id: place.id,
        category: place.category,
        lat: place.lat,
        lng: place.lng,
        rating: place.rating,
        // Hours only when the server already has them (no Google request for this).
        periods: this.details.cachedPeriods(place.id),
      })),
    });

    const chosen = new Set(items.flatMap((item) => (item.kind === 'place' ? [item.placeId] : [])));
    return {
      items,
      seed,
      stats,
      places: usable
        .filter((place) => chosen.has(place.id))
        .map((place) => ({
          ...place,
          description: templateDescription(place),
          descriptionSource: 'template' as const,
        })),
    };
  }
}
