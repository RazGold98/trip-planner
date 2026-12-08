import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { LlmService } from '../llm/llm.service';
import { extractJson } from '../llm/utils/extract-json';
import type { PlanQuery } from '../places/place.types';
import type { TripInterest, TripPurpose } from '../trips/trip-options';
import {
  sanitizeNotesForPlan,
  SEARCH_PLAN_PROMPT_VERSION,
  SEARCH_PLAN_SYSTEM_PROMPT,
  searchPlanUserMessage,
} from './search-plan.prompt';
import { SearchPlan } from './search-plan.schema';
import { validateSearchPlan } from './search-plan.validation';

/** At most one plan generation (LLM call) per trip per minute. */
export const REGENERATION_COOLDOWN_MS = 60_000;

/** The trip fields that shape the plan. */
export type SearchPlanTrip = {
  _id: Types.ObjectId | string;
  destinationCity: string;
  destinationCountry: string;
  hotelName: string;
  interests: readonly TripInterest[];
  purposes: readonly TripPurpose[];
  /** The trip's free-text notes (sanitized and cut before use). */
  notes?: string | null;
};

/** Hash of everything the plan depends on (and the prompt version). */
export function searchPlanInputHash(trip: SearchPlanTrip): string {
  const clean = (text: string) => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
  return createHash('sha256')
    .update(
      JSON.stringify({
        v: SEARCH_PLAN_PROMPT_VERSION,
        city: clean(trip.destinationCity),
        country: clean(trip.destinationCountry),
        hotel: clean(trip.hotelName),
        interests: [...trip.interests].sort(),
        purposes: [...trip.purposes].sort(),
        notes: sanitizeNotesForPlan(trip.notes),
      }),
    )
    .digest('hex');
}

/**
 * The trip's search plan: Google Maps search texts proposed by the LLM (never places).
 *
 * - Reused from MongoDB while the inputs (inputHash) are unchanged: no LLM call.
 * - Otherwise generated with LlmService (JSON mode, low temperature), parsed with
 *   extractJson and validated strictly; at most one attempt per trip per minute.
 * - Any failure (daily LLM quota, provider error, invalid JSON, nothing valid, cooldown)
 *   returns null and logs a warning without secrets: the caller keeps the old behavior.
 */
@Injectable()
export class SearchPlanService {
  private readonly logger = new Logger(SearchPlanService.name);
  private readonly inFlight = new Map<string, Promise<PlanQuery[] | null>>();

  constructor(
    @InjectModel(SearchPlan.name) private readonly plans: Model<SearchPlan>,
    private readonly llm: LlmService,
  ) {}

  /** The plan's queries, or null to fall back. Never throws. */
  async getPlan(trip: SearchPlanTrip): Promise<PlanQuery[] | null> {
    // No interests: the page uses the default mix, no personalized searches.
    if (trip.interests.length === 0) return null;

    const tripId = String(trip._id);
    const running = this.inFlight.get(tripId);
    if (running) return running;

    const promise = this.load(trip)
      .catch((err: unknown) => {
        this.logger.warn(`search plan unavailable (${describe(err)}); using the standard search`);
        return null;
      })
      .finally(() => this.inFlight.delete(tripId));
    this.inFlight.set(tripId, promise);
    return promise;
  }

  /**
   * The stored plan only (MongoDB, never the LLM): null when there is none or it is out of
   * date. Used by the schedule builder, which must not call the model.
   */
  async getStoredPlan(trip: SearchPlanTrip): Promise<PlanQuery[] | null> {
    if (trip.interests.length === 0) return null;
    try {
      const stored = await this.plans
        .findOne({ tripId: new Types.ObjectId(String(trip._id)) })
        .lean()
        .exec();
      if (!stored || stored.inputHash !== searchPlanInputHash(trip) || !stored.queries.length) {
        return null;
      }
      return stored.queries.map(({ interest, query }) => ({ interest, query }));
    } catch {
      return null;
    }
  }

  /** Forget a trip's plan (the trip was deleted). */
  async remove(tripId: Types.ObjectId | string): Promise<void> {
    await this.plans.deleteOne({ tripId: new Types.ObjectId(String(tripId)) }).exec();
  }

  private async load(trip: SearchPlanTrip): Promise<PlanQuery[] | null> {
    const tripId = new Types.ObjectId(String(trip._id));
    const inputHash = searchPlanInputHash(trip);

    const stored = await this.plans.findOne({ tripId }).lean().exec();
    if (stored && stored.inputHash === inputHash && stored.queries.length > 0) {
      return stored.queries.map(({ interest, query }) => ({ interest, query }));
    }

    if (!(await this.claimAttempt(tripId))) {
      this.logger.debug('search plan regeneration skipped (at most once a minute per trip)');
      return null;
    }

    const result = await this.llm.complete({
      system: SEARCH_PLAN_SYSTEM_PROMPT,
      messages: [
        {
          role: 'user',
          content: searchPlanUserMessage({
            city: trip.destinationCity,
            country: trip.destinationCountry,
            hotelName: trip.hotelName,
            interests: trip.interests,
            purposes: trip.purposes,
            notes: sanitizeNotesForPlan(trip.notes),
          }),
        },
      ],
      json: true,
      temperature: 0.2,
    });

    const queries = validateSearchPlan(extractJson(result.text), trip.interests);
    if (!queries) {
      this.logger.warn(
        'search plan: the model answer had no valid queries; using the standard search',
      );
      return null;
    }

    await this.plans
      .updateOne({ tripId }, { $set: { queries, inputHash, createdAt: new Date() } })
      .exec();
    return queries;
  }

  /**
   * Records an attempt unless one happened in the last minute. Atomic: two requests
   * at the same moment cannot both call the LLM (the second hits the unique tripId).
   */
  private async claimAttempt(tripId: Types.ObjectId): Promise<boolean> {
    const now = new Date();
    try {
      await this.plans
        .findOneAndUpdate(
          { tripId, lastAttemptAt: { $lte: new Date(now.getTime() - REGENERATION_COOLDOWN_MS) } },
          { $set: { lastAttemptAt: now } },
          { upsert: true },
        )
        .exec();
      return true;
    } catch (err) {
      if ((err as { code?: number }).code === 11000) return false;
      throw err;
    }
  }
}

/** Error class and HTTP status only: never messages that could hold upstream text. */
function describe(err: unknown): string {
  const status = (err as { getStatus?: () => number }).getStatus?.();
  const name = (err as Error)?.name ?? 'Error';
  return status ? `${name} ${status}` : name;
}
