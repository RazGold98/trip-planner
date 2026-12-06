import { apiRequest } from './request';

export type TelegramStatus = {
  /** false: the bot is not set up on the server ("בקרוב"). */
  enabled: boolean;
  linked: boolean;
  botUsername: string | null;
};

export function getTelegramStatus(token: string, options: { signal?: AbortSignal } = {}) {
  return apiRequest<TelegramStatus>('/telegram/status', { token, signal: options.signal });
}

/** A one-time t.me link (valid 10 minutes) that links this account in Telegram. */
export function createTelegramLink(token: string) {
  return apiRequest<{ url: string; expiresInSeconds: number }>('/telegram/link-token', {
    token,
    method: 'POST',
  });
}

export function unlinkTelegram(token: string) {
  return apiRequest<{ linked: false }>('/telegram/link', { token, method: 'DELETE' });
}

/**
 * Sends the trip's schedule to the linked chat. Errors are ApiError with `data.code`:
 * NOT_LINKED / EMPTY_SCHEDULE (409) or TELEGRAM_UNAVAILABLE (502).
 */
export function sendScheduleToTelegram(token: string, tripId: string) {
  return apiRequest<{ sentDays: number; messages: number }>(
    `/trips/${encodeURIComponent(tripId)}/schedule/send`,
    { token, method: 'POST' },
  );
}
