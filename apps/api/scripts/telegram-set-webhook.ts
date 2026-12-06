/**
 * Points the Telegram bot at the API's webhook. A REAL call to Telegram, run by hand once
 * per deploy URL (never from tests):
 *
 *   npm run telegram:set-webhook -w @trip-planner/api -- https://<your-api>.onrender.com
 *
 * Reads TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from the environment (the root
 * .env, loaded by `node --env-file-if-exists`, or the shell). Sets the URL
 * <base>/telegram/webhook with the secret, only message and callback_query updates, and
 * drops updates waiting from before. Prints only success or Telegram's error description,
 * never the token or the secret.
 */
import { TelegramApiError, HttpTelegramClient } from '../src/telegram/telegram.client';
import { BOT_TOKEN_PATTERN, WEBHOOK_SECRET_PATTERN } from '../src/telegram/telegram.config';

async function main(): Promise<void> {
  const base = (process.argv[2] ?? '').trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/\s]+(\/[^\s]*)?$/.test(base)) {
    console.error(
      'Give the public API base URL (https only), e.g.:\n' +
        '  npm run telegram:set-webhook -w @trip-planner/api -- https://<your-api>.onrender.com',
    );
    process.exitCode = 1;
    return;
  }
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim() ?? '';
  if (!BOT_TOKEN_PATTERN.test(token) || !WEBHOOK_SECRET_PATTERN.test(secret)) {
    console.error(
      'TELEGRAM_BOT_TOKEN or TELEGRAM_WEBHOOK_SECRET is missing or malformed in the environment. ' +
        'Nothing was sent.',
    );
    process.exitCode = 1;
    return;
  }

  const url = `${base}/telegram/webhook`;
  try {
    await new HttpTelegramClient(token).setWebhook({
      url,
      secretToken: secret,
      allowedUpdates: ['message', 'callback_query'],
      dropPendingUpdates: true,
    });
    console.log(`Webhook set: ${url}`);
  } catch (err) {
    const message =
      err instanceof TelegramApiError
        ? `${err.kind}${err.description ? `: ${err.description}` : ''}`
        : 'unexpected error';
    console.error(`Telegram refused the webhook (${message}).`);
    process.exitCode = 1;
  }
}

void main();
