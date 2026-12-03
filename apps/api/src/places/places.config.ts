import type { ConfigService } from '@nestjs/config';

export const PLACES_PROVIDERS = ['fake', 'google'] as const;
export type PlacesProviderName = (typeof PLACES_PROVIDERS)[number];

/**
 * Nearby Search Pro is free up to 5,000 requests a month, then about $0.032 per request.
 * 150 a day (~4,500 a month) stays inside the free tier.
 */
export const DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY = 150;

/** Places settings read from env, with defaults. env.validation.ts has already checked them. */
export type PlacesConfig = {
  provider: PlacesProviderName;
  /** Never log this. */
  googleKey: string | undefined;
  googleMaxRequestsPerDay: number;
  /**
   * Off by default. Rating and opening hours are billed at a higher SKU than
   * the basic fields, so turn this on only after checking cost and terms.
   */
  googleIncludeRatingAndHours: boolean;
};

export function readPlacesConfig(config: ConfigService): PlacesConfig {
  const provider = config.get<string>('PLACES_PROVIDER')?.trim() || 'fake';
  const key = config.get<string>('GOOGLE_MAPS_SERVER_KEY')?.trim();
  const cap = Number(config.get<string | number>('GOOGLE_MAX_REQUESTS_PER_DAY'));

  return {
    provider: provider === 'google' ? 'google' : 'fake',
    googleKey: key || undefined,
    googleMaxRequestsPerDay:
      Number.isInteger(cap) && cap > 0 ? cap : DEFAULT_GOOGLE_MAX_REQUESTS_PER_DAY,
    googleIncludeRatingAndHours:
      String(config.get('GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS') ?? '').trim() === 'true',
  };
}
