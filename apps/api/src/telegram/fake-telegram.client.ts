import {
  type SendMessageOptions,
  type SentMessage,
  type SetWebhookParams,
  TelegramApiError,
  TelegramClient,
  type WebhookInfo,
} from './telegram.client';

export type FakeTelegramCall =
  | { method: 'sendMessage'; chatId: number; html: string; options: SendMessageOptions }
  | {
      method: 'editMessageText';
      chatId: number;
      messageId: number;
      html: string;
      options: SendMessageOptions;
    }
  | { method: 'answerCallbackQuery'; callbackQueryId: string; text?: string }
  | { method: 'sendChatAction'; chatId: number; action: string }
  | { method: 'removeInlineKeyboard'; chatId: number; messageId: number }
  | { method: 'setWebhook'; params: SetWebhookParams }
  | { method: 'getWebhookInfo' };

/** Telegram without the network: records every call; failNext() makes the next call fail. */
export class FakeTelegramClient extends TelegramClient {
  readonly calls: FakeTelegramCall[] = [];
  private nextMessageId = 100;
  private failures: TelegramApiError[] = [];
  private methodFailures: { method: FakeTelegramCall['method']; error: TelegramApiError }[] = [];

  /** The next calls throw these errors, in order. */
  failNext(...errors: TelegramApiError[]): void {
    this.failures.push(...errors);
  }

  /** The next call of `method` throws `error` (other calls are not affected). */
  failOn(method: FakeTelegramCall['method'], error: TelegramApiError): void {
    this.methodFailures.push({ method, error });
  }

  /** The text of every sendMessage, in order (optionally to one chat). */
  sentTexts(chatId?: number): string[] {
    return this.calls.flatMap((call) =>
      call.method === 'sendMessage' && (chatId === undefined || call.chatId === chatId)
        ? [call.html]
        : [],
    );
  }

  reset(): void {
    this.calls.length = 0;
    this.failures.length = 0;
    this.methodFailures.length = 0;
  }

  async sendMessage(
    chatId: number,
    html: string,
    options: SendMessageOptions = {},
  ): Promise<SentMessage> {
    this.maybeFail('sendMessage');
    this.calls.push({ method: 'sendMessage', chatId, html, options });
    this.nextMessageId += 1;
    return { message_id: this.nextMessageId };
  }

  async editMessageText(
    chatId: number,
    messageId: number,
    html: string,
    options: SendMessageOptions = {},
  ): Promise<void> {
    this.maybeFail('editMessageText');
    this.calls.push({ method: 'editMessageText', chatId, messageId, html, options });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    this.maybeFail('answerCallbackQuery');
    this.calls.push({ method: 'answerCallbackQuery', callbackQueryId, text });
  }

  async removeInlineKeyboard(chatId: number, messageId: number): Promise<void> {
    this.maybeFail('removeInlineKeyboard');
    this.calls.push({ method: 'removeInlineKeyboard', chatId, messageId });
  }

  async sendChatAction(chatId: number, action: 'typing'): Promise<void> {
    this.maybeFail('sendChatAction');
    this.calls.push({ method: 'sendChatAction', chatId, action });
  }

  async setWebhook(params: SetWebhookParams): Promise<void> {
    this.maybeFail('setWebhook');
    this.calls.push({ method: 'setWebhook', params });
  }

  async getWebhookInfo(): Promise<WebhookInfo> {
    this.maybeFail('getWebhookInfo');
    this.calls.push({ method: 'getWebhookInfo' });
    return { url: '', pending_update_count: 0 };
  }

  private maybeFail(method: FakeTelegramCall['method']): void {
    const index = this.methodFailures.findIndex((f) => f.method === method);
    if (index >= 0) throw this.methodFailures.splice(index, 1)[0].error;
    const error = this.failures.shift();
    if (error) throw error;
  }
}
