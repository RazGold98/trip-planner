import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { LlmService } from '../llm/llm.service';
import type { Place } from '../places/place.types';
import { type DescriptionInput, generateDescriptions } from './description.generator';
import { templateDescription } from './template-description';
import { TripPlacesMemory } from './trip-places.memory';

/** Accepted AI descriptions are kept in memory for 1 hour (never in the database). */
export const DESCRIPTION_CACHE_TTL_MS = 60 * 60 * 1000;
const DESCRIPTION_CACHE_MAX = 5000;

export type PlaceDescription = { text: string; source: 'ai' | 'template' };
export type DescriptionsResponse = { descriptions: Record<string, PlaceDescription> };

function inputOf(place: Place): DescriptionInput {
  return {
    name: place.name,
    category: place.category,
    ...(place.subcategory ? { subcategory: place.subcategory } : {}),
    distanceMeters: place.distanceMeters,
  };
}

function inputHash(input: DescriptionInput): string {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 16);
}

/**
 * Short Hebrew descriptions for a trip's places: one LLM call per request for the places
 * not cached yet, every answer checked (description.validation.ts), and the template
 * for anything rejected or when the LLM is unavailable. Never throws because of the LLM.
 */
@Injectable()
export class DescriptionService {
  private readonly logger = new Logger(DescriptionService.name);
  private readonly cache = new Map<string, { expiresAt: number; text: string }>();

  constructor(
    private readonly llm: LlmService,
    private readonly memory: TripPlacesMemory,
  ) {}

  async describe(tripId: string, placeIds: readonly string[]): Promise<DescriptionsResponse> {
    const places = this.memory.find(tripId, [...new Set(placeIds)]);
    const descriptions: Record<string, PlaceDescription> = {};
    const todo: { place: Place; input: DescriptionInput; key: string }[] = [];

    for (const place of places) {
      const input = inputOf(place);
      const key = `${tripId}|${place.id}|${inputHash(input)}`;
      const cached = this.cache.get(key);
      if (cached && cached.expiresAt > Date.now()) {
        descriptions[place.id] = { text: cached.text, source: 'ai' };
      } else {
        todo.push({ place, input, key });
      }
    }
    if (todo.length === 0) return { descriptions };

    const outcome = await generateDescriptions(
      this.llm,
      todo.map((item) => item.input),
    );
    if (outcome.failure) {
      this.logger.warn(
        `descriptions: using templates for ${todo.length} places (${outcome.failure})`,
      );
    }
    let rejected = 0;
    todo.forEach(({ place, key }, index) => {
      const item = outcome.items[index];
      if (item?.status === 'accepted') {
        descriptions[place.id] = { text: item.text, source: 'ai' };
        this.remember(key, item.text);
      } else {
        if (!outcome.failure) rejected += 1;
        descriptions[place.id] = { text: templateDescription(place), source: 'template' };
      }
    });
    if (rejected > 0) {
      this.logger.debug(`descriptions: ${rejected} of ${todo.length} answers rejected`);
    }
    return { descriptions };
  }

  private remember(key: string, text: string): void {
    const now = Date.now();
    if (this.cache.size >= DESCRIPTION_CACHE_MAX) {
      for (const [k, entry] of this.cache) if (entry.expiresAt <= now) this.cache.delete(k);
      while (this.cache.size >= DESCRIPTION_CACHE_MAX) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.cache.delete(oldest);
      }
    }
    this.cache.set(key, { expiresAt: now + DESCRIPTION_CACHE_TTL_MS, text });
  }
}
