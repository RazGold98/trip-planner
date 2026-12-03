import { LLM_PROVIDERS } from '../llm/llm.config';
import { LLM_REASONING_EFFORTS } from '../llm/llm.types';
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
  validateLlmEnv(config);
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

/** LLM settings. All optional with LLM_PROVIDER=fake; the defaults live in llm.config.ts. */
function validateLlmEnv(config: Record<string, unknown>): void {
  const provider = config.LLM_PROVIDER;
  if (!isBlank(provider) && !(LLM_PROVIDERS as readonly unknown[]).includes(provider)) {
    throw new Error(
      `LLM_PROVIDER must be one of: ${LLM_PROVIDERS.join(', ')} (got "${String(provider)}").`,
    );
  }

  if (provider === 'openrouter') {
    const missing = ['OPENROUTER_API_KEY', 'OPENROUTER_MODEL'].filter((key) =>
      isBlank(config[key]),
    );
    if (missing.length > 0) {
      throw new Error(
        [
          `LLM_PROVIDER=openrouter needs ${missing.join(' and ')}, which ${
            missing.length > 1 ? 'are' : 'is'
          } missing or empty.`,
          'Set them in the root .env file (OPENROUTER_MODEL is a model id such as',
          'provider/model-name from openrouter.ai/models), or use LLM_PROVIDER=fake.',
        ].join('\n'),
      );
    }
  }

  const effort = config.LLM_REASONING_EFFORT;
  if (
    !isBlank(effort) &&
    !(LLM_REASONING_EFFORTS as readonly string[]).includes(String(effort).trim())
  ) {
    throw new Error(`LLM_REASONING_EFFORT must be one of: ${LLM_REASONING_EFFORTS.join(', ')}.`);
  }

  for (const key of ['LLM_MAX_REQUESTS_PER_DAY', 'LLM_TIMEOUT_MS', 'LLM_MAX_OUTPUT_TOKENS']) {
    const value = config[key];
    if (!isBlank(value) && !/^[1-9]\d*$/.test(String(value).trim())) {
      throw new Error(`${key} must be a positive whole number.`);
    }
  }
}
