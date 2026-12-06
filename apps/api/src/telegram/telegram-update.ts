/**
 * Telegram updates, read leniently: Telegram sends many fields we do not use, so the body
 * is not checked against a DTO. Only the fields below are read, and each is type-checked.
 */
export type ParsedUpdate =
  | { type: 'message'; updateId: number; chatId: number; chatType: string; text: string }
  | {
      type: 'callback';
      updateId: number;
      callbackId: string;
      data: string;
      chatId: number;
      chatType: string;
      messageId: number;
    }
  | { type: 'ignored'; updateId: number };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isId = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);

/** The update, or null when it has no usable update_id. */
export function parseUpdate(body: unknown): ParsedUpdate | null {
  if (!isObject(body) || !isId(body.update_id)) return null;
  const updateId = body.update_id;

  const message = body.message;
  if (isObject(message)) {
    const chat = message.chat;
    if (
      isObject(chat) &&
      isId(chat.id) &&
      typeof chat.type === 'string' &&
      typeof message.text === 'string'
    ) {
      return {
        type: 'message',
        updateId,
        chatId: chat.id,
        chatType: chat.type,
        text: message.text,
      };
    }
    return { type: 'ignored', updateId };
  }

  const callback = body.callback_query;
  if (isObject(callback)) {
    const msg = callback.message;
    const chat = isObject(msg) ? msg.chat : undefined;
    if (
      typeof callback.id === 'string' &&
      typeof callback.data === 'string' &&
      isObject(msg) &&
      isId(msg.message_id) &&
      isObject(chat) &&
      isId(chat.id) &&
      typeof chat.type === 'string'
    ) {
      return {
        type: 'callback',
        updateId,
        callbackId: callback.id,
        data: callback.data,
        chatId: chat.id,
        chatType: chat.type,
        messageId: msg.message_id,
      };
    }
  }
  return { type: 'ignored', updateId };
}

/** "/start abc" → { command: 'start', arg: 'abc' }; "/today@YoniTripGuideBot" → today. Null for plain text. */
export function parseCommand(text: string): { command: string; arg: string } | null {
  const match = /^\/([A-Za-z_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/.exec(text.trim());
  return match ? { command: match[1].toLowerCase(), arg: (match[2] ?? '').trim() } : null;
}
