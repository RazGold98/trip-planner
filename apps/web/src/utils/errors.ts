/**
 * Turns anything thrown (Error, API message string or string[]) into one
 * user-facing string. API validation errors come back as an array of messages.
 */
export function formatErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : error;

  if (Array.isArray(message)) {
    return message.join(', ');
  }
  if (typeof message === 'string' && message.trim() !== '') {
    return message;
  }
  return fallback;
}
