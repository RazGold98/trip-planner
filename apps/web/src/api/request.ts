import { API_BASE } from '../config';
import { formatErrorMessage } from '../utils/errors';

/** A non-2xx response from the API. `status` is the HTTP status code. */
export class ApiError extends Error {
  readonly status: number;
  /** The parsed error body (e.g. the current schedule on a 409). */
  readonly data: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export type ApiRequestOptions = {
  token: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Lets the request finish after the page is closed (small bodies only). */
  keepalive?: boolean;
};

/**
 * Calls `${API_BASE}${path}` with the bearer token and JSON headers.
 * Returns the parsed JSON body, or throws ApiError on a non-2xx status.
 */
export async function apiRequest<T>(
  path: string,
  { token, method = 'GET', body, signal, keepalive }: ApiRequestOptions,
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
    keepalive,
  });

  const text = await res.text();
  const data: unknown = text ? safeJsonParse(text) : undefined;

  if (!res.ok) {
    // Nest errors look like { statusCode, message, error }; message may be a string[].
    const message =
      data && typeof data === 'object' && 'message' in data
        ? (data as { message: unknown }).message
        : undefined;
    throw new ApiError(
      res.status,
      formatErrorMessage(message, `שגיאה בבקשה לשרת (${res.status})`),
      data,
    );
  }

  return data as T;
}

function safeJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
