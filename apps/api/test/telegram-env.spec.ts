import { validateEnv } from '../src/config/env.validation';

const base = { MONGODB_URI: 'mongodb://localhost/test', JWT_SECRET: 'x' };
const FAKE_TOKEN = '123456789:AAFakeTokenForTestsOnly_abcdefghij';
const FAKE_SECRET = 'fake_webhook_secret-0123456789';
const full = {
  TELEGRAM_BOT_TOKEN: FAKE_TOKEN,
  TELEGRAM_WEBHOOK_SECRET: FAKE_SECRET,
  TELEGRAM_BOT_USERNAME: 'YoniTripGuideBot',
};

/** Runs validateEnv and returns the error message ('' when it passes). */
function errorOf(env: Record<string, unknown>): string {
  try {
    validateEnv(env);
    return '';
  } catch (err) {
    return (err as Error).message;
  }
}

describe('validateEnv: Telegram settings (unit)', () => {
  it('passes with no Telegram settings (the bot is off)', () => {
    expect(errorOf(base)).toBe('');
  });

  it('passes with all three settings and a time zone', () => {
    expect(errorOf({ ...base, ...full, TELEGRAM_DEFAULT_TIMEZONE: 'Europe/Rome' })).toBe('');
  });

  it.each(['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'TELEGRAM_BOT_USERNAME'])(
    'fails clearly when only %s is missing',
    (key) => {
      const message = errorOf({ ...base, ...full, [key]: '' });
      expect(message).toMatch(/The Telegram bot needs all of/);
      expect(message).toContain(`Missing or empty: ${key}`);
    },
  );

  it('fails when only one of them is set, naming the other two', () => {
    const message = errorOf({ ...base, TELEGRAM_BOT_USERNAME: 'YoniTripGuideBot' });
    expect(message).toContain('Missing or empty: TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET');
  });

  it.each(['short', 'has spaces in it here', 'bad!chars!0123456789', 'x'.repeat(257)])(
    'rejects the webhook secret %p',
    (secret) => {
      expect(errorOf({ ...base, ...full, TELEGRAM_WEBHOOK_SECRET: secret })).toMatch(
        /TELEGRAM_WEBHOOK_SECRET must be 16 to 256 characters/,
      );
    },
  );

  it('rejects a username with @ and one that is not a bot', () => {
    expect(errorOf({ ...base, ...full, TELEGRAM_BOT_USERNAME: '@YoniTripGuideBot' })).toMatch(
      /without the @/,
    );
    expect(errorOf({ ...base, ...full, TELEGRAM_BOT_USERNAME: 'YoniTripGuide' })).toMatch(
      /ending in "bot"/,
    );
  });

  it('rejects a malformed token', () => {
    expect(errorOf({ ...base, ...full, TELEGRAM_BOT_TOKEN: 'not-a-token' })).toMatch(
      /BotFather token/,
    );
  });

  it('rejects an unknown time zone', () => {
    expect(errorOf({ ...base, TELEGRAM_DEFAULT_TIMEZONE: 'Mars/Olympus' })).toMatch(
      /IANA time zone/,
    );
  });

  it('never puts a value in the message', () => {
    for (const env of [
      { ...base, ...full, TELEGRAM_WEBHOOK_SECRET: '' },
      { ...base, ...full, TELEGRAM_BOT_USERNAME: '' },
      { ...base, ...full, TELEGRAM_WEBHOOK_SECRET: 'short!' },
      { ...base, ...full, TELEGRAM_BOT_TOKEN: '12345:bad token' },
    ]) {
      const message = errorOf(env);
      expect(message).not.toBe('');
      expect(message).not.toContain(FAKE_TOKEN);
      expect(message).not.toContain(FAKE_SECRET);
      expect(message).not.toContain('bad token');
    }
  });
});
