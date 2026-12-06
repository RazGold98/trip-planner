import type { ConfigService } from '@nestjs/config';

/** The three settings that switch the bot on. All of them, or none. */
export const TELEGRAM_REQUIRED_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'TELEGRAM_BOT_USERNAME',
] as const;

export const DEFAULT_TELEGRAM_TIMEZONE = 'Asia/Jerusalem';

/** Telegram's own rule for secret_token: 1-256 of A-Z a-z 0-9 _ -. We also ask for 16+. */
export const WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{16,256}$/;
/** A bot username: 5-32 characters, letters, digits and _, ending in "bot". */
export const BOT_USERNAME_PATTERN = /^[A-Za-z][A-Za-z0-9_]{1,28}[Bb][Oo][Tt]$/;
/** What BotFather hands out: "<bot id>:<secret part>". */
export const BOT_TOKEN_PATTERN = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;

export type TelegramConfig =
  | { enabled: false; timezone: string }
  | {
      enabled: true;
      token: string;
      webhookSecret: string;
      botUsername: string;
      timezone: string;
    };

/** True when the IANA zone name is known to this Node (e.g. "Asia/Jerusalem"). */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The Telegram settings (env.validation.ts has already checked them). */
export function readTelegramConfig(config: ConfigService): TelegramConfig {
  const value = (key: string) => String(config.get(key) ?? '').trim();
  const timezone = value('TELEGRAM_DEFAULT_TIMEZONE') || DEFAULT_TELEGRAM_TIMEZONE;
  const [token, webhookSecret, botUsername] = TELEGRAM_REQUIRED_KEYS.map(value);
  if (!token || !webhookSecret || !botUsername) return { enabled: false, timezone };
  return { enabled: true, token, webhookSecret, botUsername, timezone };
}
