import { Logger } from '@nestjs/common';

/** One inline keyboard button (callback_data is at most 64 bytes). */
export type InlineButton = { text: string; callback_data: string };
export type InlineKeyboard = InlineButton[][];

/** Buttons under the text field (each sends its text as a message). */
export type ReplyKeyboard = string[][];

/**
 * keyboard: inline buttons on the message. replyKeyboard: a persistent keyboard of Hebrew
 * buttons under the text field. removeKeyboard: takes that keyboard away. One at a time.
 */
export type SendMessageOptions = {
  keyboard?: InlineKeyboard;
  replyKeyboard?: ReplyKeyboard;
  removeKeyboard?: boolean;
};

/** The reply_markup for sendMessage (inline buttons, a reply keyboard, or its removal). */
export function replyMarkup(options: SendMessageOptions): Record<string, unknown> {
  if (options.keyboard) return { reply_markup: { inline_keyboard: options.keyboard } };
  if (options.replyKeyboard) {
    return {
      reply_markup: {
        keyboard: options.replyKeyboard.map((row) => row.map((text) => ({ text }))),
        resize_keyboard: true,
        is_persistent: true,
      },
    };
  }
  if (options.removeKeyboard) return { reply_markup: { remove_keyboard: true } };
  return {};
}

/** The parts of Telegram's answer we use. */
export type SentMessage = { message_id: number };

export type WebhookInfo = {
  url: string;
  pending_update_count: number;
  last_error_date?: number;
  last_error_message?: string;
};

export type SetWebhookParams = {
  url: string;
  secretToken: string;
  allowedUpdates: string[];
  dropPendingUpdates: boolean;
};

/**
 * Why a Telegram call failed, safe to log and to show (never the token, the secret or
 * the request URL).
 *  - chat_gone: the chat does not exist any more (deleted account, chat not found).
 *  - blocked: the user blocked the bot (the chat may come back).
 *  - rejected: Telegram refused the request for another reason (bad request).
 *  - rate_limited: Telegram asked us to slow down.
 *  - unavailable: network error, timeout or a Telegram server error.
 */
export type TelegramErrorKind =
  'chat_gone' | 'blocked' | 'rejected' | 'rate_limited' | 'unavailable';

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly kind: TelegramErrorKind,
    /** Telegram's own description (it never contains our token). */
    readonly description = '',
    readonly status = 0,
  ) {
    super(`Telegram ${method} failed (${kind}${status ? `, ${status}` : ''})`);
    this.name = 'TelegramApiError';
  }
}

/** The Nest injection token. Tests replace it with FakeTelegramClient. */
export abstract class TelegramClient {
  abstract sendMessage(
    chatId: number,
    html: string,
    options?: SendMessageOptions,
  ): Promise<SentMessage>;
  abstract editMessageText(
    chatId: number,
    messageId: number,
    html: string,
    options?: SendMessageOptions,
  ): Promise<void>;
  abstract answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void>;
  /** Removes the inline buttons of a message (they cannot be tapped again). */
  abstract removeInlineKeyboard(chatId: number, messageId: number): Promise<void>;
  /** "typing..." in the chat for about 5 seconds (or until the next message). */
  abstract sendChatAction(chatId: number, action: 'typing'): Promise<void>;
  abstract setWebhook(params: SetWebhookParams): Promise<void>;
  abstract getWebhookInfo(): Promise<WebhookInfo>;
}

export const TELEGRAM_TIMEOUT_MS = 8000;
const API_ORIGIN = 'https://api.telegram.org';

/** Classifies Telegram's error answer by its status and description. */
export function errorKind(status: number, description: string): TelegramErrorKind {
  const text = description.toLowerCase();
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  if (status === 403) {
    return text.includes('deactivated') || text.includes('kicked') ? 'chat_gone' : 'blocked';
  }
  if (status === 400 && text.includes('chat not found')) return 'chat_gone';
  return 'rejected';
}

/**
 * The Telegram Bot API over fetch. One request per call, an 8 second timeout and no
 * retries (a retry could send a message twice). The request URL holds the token, so it
 * is built here and never logged, thrown or returned.
 */
export class HttpTelegramClient extends TelegramClient {
  private readonly logger = new Logger('TelegramClient');

  constructor(private readonly token: string) {
    super();
  }

  async sendMessage(
    chatId: number,
    html: string,
    options: SendMessageOptions = {},
  ): Promise<SentMessage> {
    return this.call<SentMessage>('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      disable_web_page_preview: true,
      ...replyMarkup(options),
    });
  }

  async editMessageText(
    chatId: number,
    messageId: number,
    html: string,
    options: SendMessageOptions = {},
  ): Promise<void> {
    await this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      disable_web_page_preview: true,
      ...(options.keyboard ? { reply_markup: { inline_keyboard: options.keyboard } } : {}),
    });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    await this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      ...(text ? { text } : {}),
    });
  }

  async removeInlineKeyboard(chatId: number, messageId: number): Promise<void> {
    await this.call('editMessageReplyMarkup', {
      chat_id: chatId,
      message_id: messageId,
      reply_markup: { inline_keyboard: [] },
    });
  }

  async sendChatAction(chatId: number, action: 'typing'): Promise<void> {
    await this.call('sendChatAction', { chat_id: chatId, action });
  }

  async setWebhook(params: SetWebhookParams): Promise<void> {
    await this.call('setWebhook', {
      url: params.url,
      secret_token: params.secretToken,
      allowed_updates: params.allowedUpdates,
      drop_pending_updates: params.dropPendingUpdates,
    });
  }

  async getWebhookInfo(): Promise<WebhookInfo> {
    return this.call<WebhookInfo>('getWebhookInfo', {});
  }

  private async call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${API_ORIGIN}/bot${this.token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
      });
    } catch (err) {
      // The fetch error may carry the URL in its cause: only its name goes on.
      const name = (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'network error';
      this.logger.warn(`telegram ${method} failed (${name})`);
      throw new TelegramApiError(method, 'unavailable');
    }

    let data: { ok?: boolean; result?: T; description?: string } | undefined;
    try {
      data = (await res.json()) as typeof data;
    } catch {
      data = undefined;
    }
    if (res.ok && data?.ok) return data.result as T;

    const description = this.safe(String(data?.description ?? '')).slice(0, 200);
    throw new TelegramApiError(method, errorKind(res.status, description), description, res.status);
  }

  /** Belt and braces: Telegram's text never holds the token, but never pass it on if it did. */
  private safe(text: string): string {
    return this.token ? text.split(this.token).join('[token]') : text;
  }
}

/** Used when the bot is off: every call fails (the endpoints answer 404 before getting here). */
export class DisabledTelegramClient extends TelegramClient {
  private fail<T>(method: string): Promise<T> {
    return Promise.reject(
      new TelegramApiError(method, 'unavailable', 'Telegram is not configured'),
    );
  }
  sendMessage(): Promise<SentMessage> {
    return this.fail('sendMessage');
  }
  editMessageText(): Promise<void> {
    return this.fail('editMessageText');
  }
  answerCallbackQuery(): Promise<void> {
    return this.fail('answerCallbackQuery');
  }
  sendChatAction(): Promise<void> {
    return this.fail('sendChatAction');
  }
  removeInlineKeyboard(): Promise<void> {
    return this.fail('editMessageReplyMarkup');
  }
  setWebhook(): Promise<void> {
    return this.fail('setWebhook');
  }
  getWebhookInfo(): Promise<WebhookInfo> {
    return this.fail('getWebhookInfo');
  }
}
