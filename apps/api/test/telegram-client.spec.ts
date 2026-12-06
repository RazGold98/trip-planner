import { Logger } from '@nestjs/common';
import { HttpTelegramClient, TelegramApiError } from '../src/telegram/telegram.client';
import { fetchCall, jsonResponse, mockFetch } from './utils/google-test-helpers';

const TOKEN = '987654321:AAFakeTelegramTokenNeverReal_xyz123';

describe('HttpTelegramClient (unit, mocked fetch)', () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      });
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it('posts sendMessage as HTML without link previews, with the keyboard', async () => {
    const spy = mockFetch(jsonResponse({ ok: true, result: { message_id: 77 } }));
    const client = new HttpTelegramClient(TOKEN);
    const sent = await client.sendMessage(5, '<b>hi</b>', {
      keyboard: [[{ text: 'יום 1', callback_data: 'd:x:0' }]],
    });
    expect(sent).toEqual({ message_id: 77 });
    const { url, init } = fetchCall(spy);
    expect(url.origin).toBe('https://api.telegram.org');
    expect(url.pathname).toBe(`/bot${TOKEN}/sendMessage`);
    expect(init.method).toBe('POST');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init.body))).toEqual({
      chat_id: 5,
      text: '<b>hi</b>',
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [[{ text: 'יום 1', callback_data: 'd:x:0' }]] },
    });
  });

  it('sends a persistent reply keyboard, and can remove it', async () => {
    const spy = mockFetch(
      jsonResponse({ ok: true, result: { message_id: 1 } }),
      jsonResponse({ ok: true, result: { message_id: 2 } }),
    );
    const client = new HttpTelegramClient(TOKEN);
    await client.sendMessage(5, 'x', {
      replyKeyboard: [
        ['היום', 'מחר'],
        ['כל הלוז', 'עזרה'],
      ],
    });
    await client.sendMessage(5, 'y', { removeKeyboard: true });
    const bodies = spy.mock.calls.map(([, init]) => JSON.parse(String((init as RequestInit).body)));
    expect(bodies[0].reply_markup).toEqual({
      keyboard: [
        [{ text: 'היום' }, { text: 'מחר' }],
        [{ text: 'כל הלוז' }, { text: 'עזרה' }],
      ],
      resize_keyboard: true,
      is_persistent: true,
    });
    expect(bodies[0].reply_markup).not.toHaveProperty('one_time_keyboard');
    expect(bodies[1].reply_markup).toEqual({ remove_keyboard: true });
  });

  it('makes exactly one request when Telegram fails (no retries)', async () => {
    const spy = mockFetch(jsonResponse({ ok: false, description: 'Internal' }, 502));
    await expect(new HttpTelegramClient(TOKEN).sendMessage(1, 'x')).rejects.toMatchObject({
      kind: 'unavailable',
      status: 502,
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('maps Telegram error answers to safe kinds', async () => {
    mockFetch(
      jsonResponse({ ok: false, description: 'Forbidden: bot was blocked by the user' }, 403),
      jsonResponse({ ok: false, description: 'Bad Request: chat not found' }, 400),
      jsonResponse({ ok: false, description: 'Too Many Requests: retry after 3' }, 429),
    );
    const client = new HttpTelegramClient(TOKEN);
    await expect(client.sendMessage(1, 'x')).rejects.toMatchObject({ kind: 'blocked' });
    await expect(client.sendMessage(1, 'x')).rejects.toMatchObject({ kind: 'chat_gone' });
    await expect(client.sendMessage(1, 'x')).rejects.toMatchObject({ kind: 'rate_limited' });
  });

  it('never puts the token in an error or a log, even when the network error carries the URL', async () => {
    const leaky = new TypeError(
      `fetch failed for https://api.telegram.org/bot${TOKEN}/sendMessage`,
    );
    const timeout = Object.assign(new Error(`timeout at /bot${TOKEN}/x`), { name: 'TimeoutError' });
    mockFetch(
      leaky,
      timeout,
      // A description that (oddly) echoes the token is cleaned too.
      jsonResponse({ ok: false, description: `Unauthorized ${TOKEN}` }, 401),
    );
    const client = new HttpTelegramClient(TOKEN);
    const errors: unknown[] = [];
    for (const call of [
      () => client.sendMessage(1, 'x'),
      () => client.answerCallbackQuery('cb'),
      () => client.getWebhookInfo(),
    ]) {
      errors.push(await call().catch((err: unknown) => err));
    }
    for (const err of errors) {
      expect(err).toBeInstanceOf(TelegramApiError);
      const text = `${String(err)} ${JSON.stringify(err)} ${(err as Error).stack ?? ''}`;
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(TOKEN.split(':')[1]);
    }
    expect((errors[0] as TelegramApiError).kind).toBe('unavailable');
    expect(logs.join('\n')).not.toContain(TOKEN.split(':')[1]);
    expect(logs.join('\n')).toContain('telegram answerCallbackQuery failed (timeout)');
  });

  it('sets the webhook with the secret and only the updates we use', async () => {
    const spy = mockFetch(jsonResponse({ ok: true, result: true }));
    await new HttpTelegramClient(TOKEN).setWebhook({
      url: 'https://api.example.com/telegram/webhook',
      secretToken: 'secret_value_0123456789',
      allowedUpdates: ['message', 'callback_query'],
      dropPendingUpdates: true,
    });
    expect(fetchCall(spy).url.pathname).toBe(`/bot${TOKEN}/setWebhook`);
    expect(JSON.parse(String(fetchCall(spy).init.body))).toEqual({
      url: 'https://api.example.com/telegram/webhook',
      secret_token: 'secret_value_0123456789',
      allowed_updates: ['message', 'callback_query'],
      drop_pending_updates: true,
    });
  });
});
