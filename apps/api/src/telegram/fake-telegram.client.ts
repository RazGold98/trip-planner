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
  | { method: 'setWebhook'; params: SetWebhookParams }
  | { method: 'getWebhookInfo' };

/** Telegram without the network: records every call; failNext() makes the next call fail. */
export class FakeTelegramClient extends TelegramClient {
  readonly calls: FakeTelegramCall[] = [];
  private nextMessageId = 100;
  private failures: TelegramApiError[] = [];

  /** The next calls throw these errors, in order. */
  failNext(...errors: TelegramApiError[]): void {
    this.failures.push(...errors);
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
  }

  async sendMessage(
    chatId: number,
    html: string,
    options: SendMessageOptions = {},
  ): Promise<SentMessage> {
    this.maybeFail();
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
    this.maybeFail();
    this.calls.push({ method: 'editMessageText', chatId, messageId, html, options });
  }

  async answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
    this.maybeFail();
    this.calls.push({ method: 'answerCallbackQuery', callbackQueryId, text });
  }

  async setWebhook(params: SetWebhookParams): Promise<void> {
    this.maybeFail();
    this.calls.push({ method: 'setWebhook', params });
  }

  async getWebhookInfo(): Promise<WebhookInfo> {
    this.maybeFail();
    this.calls.push({ method: 'getWebhookInfo' });
    return { url: '', pending_update_count: 0 };
  }

  private maybeFail(): void {
    const error = this.failures.shift();
    if (error) throw error;
  }
}
