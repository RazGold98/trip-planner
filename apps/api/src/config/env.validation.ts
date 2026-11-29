import { PLACES_PROVIDERS } from '../places/places.config';

/**
 * Validates environment variables at startup (fail fast).
 * Called by ConfigModule before the app boots.
 */
const REQUIRED_KEYS = ['MONGODB_URI', 'JWT_SECRET'] as const;

const isBlank = (value: unknown): boolean => typeof value !== 'string' || value.trim() === '';

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const missing = REQUIRED_KEYS.filter((key) => isBlank(config[key]));

  if (missing.length > 0) {
    const list = missing.join(', ');
    throw new Error(
      [
        `Missing or empty environment variables: ${list}`,
        `חסרים משתני סביבה (או שהם ריקים): ${list}`,
        'Fill them in the root .env file (see .env.example) and restart the server.',
        'יש למלא אותם בקובץ ‎.env‎ בתיקיית השורש של הפרויקט (ראה ‎.env.example‎) ולהפעיל מחדש.',
      ].join('\n'),
    );
  }

  validatePlacesEnv(config);
  return config;
}

/** Places settings. All optional; the defaults live in places.config.ts. */
function validatePlacesEnv(config: Record<string, unknown>): void {
  const provider = config.PLACES_PROVIDER;
  if (!isBlank(provider) && !(PLACES_PROVIDERS as readonly unknown[]).includes(provider)) {
    throw new Error(
      `PLACES_PROVIDER must be one of: ${PLACES_PROVIDERS.join(', ')} (got "${String(provider)}").`,
    );
  }

  if (provider === 'google' && isBlank(config.GOOGLE_MAPS_SERVER_KEY)) {
    throw new Error(
      [
        'PLACES_PROVIDER=google needs GOOGLE_MAPS_SERVER_KEY, which is missing or empty.',
        'Set GOOGLE_MAPS_SERVER_KEY in the root .env file, or use PLACES_PROVIDER=fake.',
      ].join('\n'),
    );
  }

  const cap = config.GOOGLE_MAX_REQUESTS_PER_DAY;
  if (!isBlank(cap) && !/^[1-9]\d*$/.test(String(cap).trim())) {
    throw new Error('GOOGLE_MAX_REQUESTS_PER_DAY must be a positive whole number.');
  }

  const details = config.GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS;
  if (!isBlank(details) && !['true', 'false'].includes(String(details).trim())) {
    throw new Error('GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS must be "true" or "false".');
  }
}
