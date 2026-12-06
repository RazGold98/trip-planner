/**
 * Shows where the Telegram bot sends its updates and the last delivery error. A REAL
 * (read-only) call to Telegram, run by hand (never from tests):
 *
 *   npm run telegram:info -w @trip-planner/api
 *
 * Reads TELEGRAM_BOT_TOKEN from the environment (the root .env or the shell). Prints the
 * webhook URL, the pending update count and the last error, never the token or the secret.
 */
import { HttpTelegramClient, TelegramApiError } from '../src/telegram/telegram.client';
import { BOT_TOKEN_PATTERN } from '../src/telegram/telegram.config';

async function main(): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim() ?? '';
  if (!BOT_TOKEN_PATTERN.test(token)) {
    console.error(
      'TELEGRAM_BOT_TOKEN is missing or malformed in the environment. Nothing was sent.',
    );
    process.exitCode = 1;
    return;
  }
  try {
    const info = await new HttpTelegramClient(token).getWebhookInfo();
    console.log(`Webhook URL:          ${info.url || '(none)'}`);
    console.log(`Pending updates:      ${info.pending_update_count}`);
    console.log(`Last error:           ${info.last_error_message ?? '(none)'}`);
    console.log(
      `Last error date:      ${
        info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : '(none)'
      }`,
    );
  } catch (err) {
    const message =
      err instanceof TelegramApiError
        ? `${err.kind}${err.description ? `: ${err.description}` : ''}`
        : 'unexpected error';
    console.error(`Telegram did not answer (${message}).`);
    process.exitCode = 1;
  }
}

void main();
