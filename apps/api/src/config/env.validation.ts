import { DESTINATION_IMAGE_PROVIDERS } from '../destinations/destination-images.config';
import { LLM_PROVIDERS } from '../llm/llm.config';
import { isProductionEnv, MIN_PRODUCTION_JWT_SECRET_LENGTH, parseCorsOrigins } from './app.config';
import { LLM_REASONING_EFFORTS } from '../llm/llm.types';
import { PLACES_PROVIDERS } from '../places/places.config';
import {
  BOT_TOKEN_PATTERN,
  BOT_USERNAME_PATTERN,
  isValidTimeZone,
  TELEGRAM_REQUIRED_KEYS,
  WEBHOOK_SECRET_PATTERN,
} from '../telegram/telegram.config';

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

  validateServerEnv(config);
  if (isProductionEnv(config)) validateProductionEnv(config);
  validatePlacesEnv(config);
  validateLlmEnv(config);
  validateDestinationImagesEnv(config);
  validateTelegramEnv(config);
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

  for (const key of [
    'GOOGLE_MAX_REQUESTS_PER_DAY',
    'GOOGLE_DETAILS_MAX_REQUESTS_PER_DAY',
    'GOOGLE_HOURS_MAX_REQUESTS_PER_DAY',
    'GOOGLE_PHOTOS_MAX_REQUESTS_PER_DAY',
    'GOOGLE_THUMBNAILS_MAX_REQUESTS_PER_DAY',
    'GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY',
    'GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY',
    'GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY',
    'WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY',
  ]) {
    const cap = config[key];
    if (!isBlank(cap) && !/^[1-9]\d*$/.test(String(cap).trim())) {
      throw new Error(`${key} must be a positive whole number.`);
    }
  }

  const thumbnails = config.TIMELINE_PLACE_PHOTOS;
  if (!isBlank(thumbnails) && !['off', 'on'].includes(String(thumbnails).trim())) {
    throw new Error('TIMELINE_PLACE_PHOTOS must be "off" or "on".');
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

  for (const key of [
    'LLM_MAX_REQUESTS_PER_DAY',
    'LLM_BOT_MAX_REQUESTS_PER_DAY',
    'LLM_TIMEOUT_MS',
    'LLM_MAX_OUTPUT_TOKENS',
  ]) {
    const value = config[key];
    if (!isBlank(value) && !/^[1-9]\d*$/.test(String(value).trim())) {
      throw new Error(`${key} must be a positive whole number.`);
    }
  }
}

/** Settings for every environment: registration switch, CORS and the auth rate limit. */
function validateServerEnv(config: Record<string, unknown>): void {
  const registration = config.ALLOW_REGISTRATION;
  if (!isBlank(registration) && !['true', 'false'].includes(String(registration).trim())) {
    throw new Error('ALLOW_REGISTRATION must be "true" or "false".');
  }

  for (const origin of parseCorsOrigins(config.CORS_ORIGINS)) {
    if (!/^https?:\/\/[^/\s]+$/.test(origin)) {
      throw new Error(
        'CORS_ORIGINS must be a comma-separated list of origins such as https://example.com ' +
          '(scheme and host only, no path).',
      );
    }
  }

  for (const key of ['AUTH_RATE_LIMIT_PER_MINUTE', 'TRUST_PROXY_HOPS']) {
    const value = config[key];
    if (!isBlank(value) && !/^[1-9]\d*$/.test(String(value).trim())) {
      throw new Error(`${key} must be a positive whole number.`);
    }
  }
}

/**
 * NODE_ENV=production: no weak secret and no silent defaults. Messages name the
 * variable, never its value.
 */
function validateProductionEnv(config: Record<string, unknown>): void {
  const problems: string[] = [];

  if (String(config.JWT_SECRET ?? '').trim().length < MIN_PRODUCTION_JWT_SECRET_LENGTH) {
    problems.push(
      `JWT_SECRET must be at least ${MIN_PRODUCTION_JWT_SECRET_LENGTH} characters in production ` +
        '(e.g. the output of: openssl rand -base64 48).',
    );
  }
  for (const key of [
    'PLACES_PROVIDER',
    'LLM_PROVIDER',
    'ALLOW_REGISTRATION',
    'DESTINATION_IMAGES',
  ]) {
    if (isBlank(config[key])) {
      problems.push(`${key} must be set explicitly in production.`);
    }
  }

  if (problems.length > 0) {
    throw new Error(
      ['Refusing to start in production (NODE_ENV=production):', ...problems].join('\n  - '),
    );
  }
}

/** Destination photos: off (default) or wikimedia, which needs a contact for the User-Agent. */
function validateDestinationImagesEnv(config: Record<string, unknown>): void {
  const provider = config.DESTINATION_IMAGES;
  if (
    !isBlank(provider) &&
    !(DESTINATION_IMAGE_PROVIDERS as readonly unknown[]).includes(provider)
  ) {
    throw new Error(
      `DESTINATION_IMAGES must be one of: ${DESTINATION_IMAGE_PROVIDERS.join(', ')} (got "${String(provider)}").`,
    );
  }
  if (provider !== 'wikimedia') return;

  // Wikimedia's User-Agent policy asks for a way to contact the client's operator.
  const contact = String(config.DESTINATION_IMAGES_CONTACT ?? '').trim();
  if (!/^(https?:\/\/\S+|[^\s@]+@[^\s@]+\.[^\s@]+)$/.test(contact)) {
    throw new Error(
      [
        'DESTINATION_IMAGES=wikimedia needs DESTINATION_IMAGES_CONTACT: an email address or a URL',
        "(Wikimedia's User-Agent policy asks for contact details). Or use DESTINATION_IMAGES=off.",
      ].join('\n'),
    );
  }
}

/**
 * The Telegram bot is optional: all three of TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and
 * TELEGRAM_BOT_USERNAME, or none. Messages name the variable, never its value.
 */
function validateTelegramEnv(config: Record<string, unknown>): void {
  const set = TELEGRAM_REQUIRED_KEYS.filter((key) => !isBlank(config[key]));
  if (set.length > 0 && set.length < TELEGRAM_REQUIRED_KEYS.length) {
    const missing = TELEGRAM_REQUIRED_KEYS.filter((key) => isBlank(config[key]));
    throw new Error(
      [
        `The Telegram bot needs all of ${TELEGRAM_REQUIRED_KEYS.join(', ')}.`,
        `Missing or empty: ${missing.join(', ')}.`,
        'Set the missing ones, or remove all three to turn the bot off.',
      ].join('\n'),
    );
  }

  if (set.length > 0) {
    const value = (key: string) => String(config[key]).trim();
    if (!BOT_TOKEN_PATTERN.test(value('TELEGRAM_BOT_TOKEN'))) {
      throw new Error(
        'TELEGRAM_BOT_TOKEN does not look like a BotFather token ("<digits>:<letters>").',
      );
    }
    if (!WEBHOOK_SECRET_PATTERN.test(value('TELEGRAM_WEBHOOK_SECRET'))) {
      throw new Error(
        'TELEGRAM_WEBHOOK_SECRET must be 16 to 256 characters of A-Z, a-z, 0-9, _ and - only ' +
          '(e.g. the output of: openssl rand -hex 32).',
      );
    }
    const username = value('TELEGRAM_BOT_USERNAME');
    if (username.startsWith('@')) {
      throw new Error('TELEGRAM_BOT_USERNAME must be written without the @.');
    }
    if (!BOT_USERNAME_PATTERN.test(username)) {
      throw new Error(
        'TELEGRAM_BOT_USERNAME must be a bot username (5 to 32 letters, digits or _, ending in "bot").',
      );
    }
  }

  const zone = config.TELEGRAM_DEFAULT_TIMEZONE;
  if (!isBlank(zone) && !isValidTimeZone(String(zone).trim())) {
    throw new Error(
      'TELEGRAM_DEFAULT_TIMEZONE must be an IANA time zone such as Asia/Jerusalem or Europe/Rome.',
    );
  }
}
