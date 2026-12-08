import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import {
  type DestinationDetails,
  DestinationSearchSource,
  type DestinationSuggestion,
  looseText,
} from './destination-search.source';
import { DetailsLimitReachedError } from './place-details.service';

/** Identical searches are answered from memory for this long. */
export const DESTINATION_SEARCH_TTL_MS = 10 * 60 * 1000;
/** A resolved city (and its optional English names) is kept this long. */
export const DESTINATION_DETAILS_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
export const DESTINATION_SEARCH_LIMIT_MESSAGE = 'Destination search limit reached for today';
export const DESTINATION_NOT_FOUND_MESSAGE = 'Destination not found';

/** The canonical destination stored on a trip. */
export type CanonicalDestination = {
  placeId: string;
  cityHe: string;
  /** From a second (English) details request: optional, cached. */
  cityEn?: string;
  countryHe: string;
  countryEn?: string;
  countryCode?: string;
  lat: number;
  lng: number;
};

type Cached<T> = { expiresAt: number; value: T };

function remember<T>(
  cache: Map<string, Cached<T>>,
  key: string,
  value: T,
  ttl: number,
  now: number,
) {
  for (const [k, entry] of cache) if (entry.expiresAt <= now) cache.delete(k);
  cache.delete(key);
  while (cache.size >= CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  cache.set(key, { expiresAt: now + ttl, value });
}

/**
 * The trip form's destination search: Google city suggestions (cached 10 minutes per
 * text) and the picked city's canonical names and coordinates (cached a day per place).
 * Its own daily cap answers 503 like the shared cap.
 */
@Injectable()
export class DestinationSearchService {
  private readonly logger = new Logger(DestinationSearchService.name);
  private readonly searches = new Map<string, Cached<DestinationSuggestion[]>>();
  private readonly resolved = new Map<string, Cached<CanonicalDestination>>();
  /** Tests move the clock. */
  now: () => number = () => Date.now();

  constructor(private readonly source: DestinationSearchSource) {}

  async autocomplete(input: string, sessionToken: string): Promise<DestinationSuggestion[]> {
    const key = looseText(input);
    const cached = this.searches.get(key);
    if (cached && cached.expiresAt > this.now()) return cached.value;
    const suggestions = await this.guard(() => this.source.autocomplete(input, sessionToken));
    remember(this.searches, key, suggestions, DESTINATION_SEARCH_TTL_MS, this.now());
    return suggestions;
  }

  /** The picked suggestion as canonical names (Hebrew; English when available). Ends the session. */
  async resolve(placeId: string, sessionToken: string): Promise<CanonicalDestination> {
    const cached = this.resolved.get(placeId);
    if (cached && cached.expiresAt > this.now()) return cached.value;

    const he = await this.guard(() => this.source.details(placeId, 'he', sessionToken));
    if (!he || !he.city || !he.country) throw new NotFoundException(DESTINATION_NOT_FOUND_MESSAGE);

    // The English names need a second request: optional (a failure or the cap only
    // leaves them out) and cached with the rest.
    let en: DestinationDetails | null = null;
    try {
      en = await this.source.details(placeId, 'en');
    } catch (err) {
      this.logger.warn(
        `English destination names unavailable (${(err as Error)?.name ?? 'Error'})`,
      );
    }

    const destination: CanonicalDestination = {
      placeId: he.placeId,
      cityHe: he.city,
      countryHe: he.country,
      ...(en?.city ? { cityEn: en.city } : {}),
      ...(en?.country ? { countryEn: en.country } : {}),
      ...(he.countryCode ? { countryCode: he.countryCode } : {}),
      lat: he.lat,
      lng: he.lng,
    };
    remember(this.resolved, placeId, destination, DESTINATION_DETAILS_TTL_MS, this.now());
    return destination;
  }

  private async guard<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (err) {
      if (err instanceof DetailsLimitReachedError) {
        throw new ServiceUnavailableException(DESTINATION_SEARCH_LIMIT_MESSAGE);
      }
      throw err;
    }
  }
}
