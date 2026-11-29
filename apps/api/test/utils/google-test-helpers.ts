import type { ConfigService } from '@nestjs/config';

/** Obviously fake key used in unit tests. */
export const TEST_GOOGLE_KEY = 'test-google-key-not-real';

/**
 * A minimal ConfigService that only knows `values`. Unlike the real one it
 * never falls back to process.env, so a real key in the shell can't leak in.
 */
export function stubConfig(values: Record<string, string | undefined> = {}): ConfigService {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Replaces global fetch for one test. Restore with jest.restoreAllMocks(). */
export function mockFetch(...responses: (Response | Error)[]): jest.SpyInstance {
  const spy = jest.spyOn(globalThis, 'fetch');
  for (const r of responses) {
    if (r instanceof Error) spy.mockRejectedValueOnce(r);
    else spy.mockResolvedValueOnce(r);
  }
  // Anything beyond the planned responses is a bug in the test, never a real call.
  spy.mockImplementation(() => Promise.reject(new Error('unexpected fetch call in test')));
  return spy;
}

/** The [url, init] of the n-th fetch call. */
export function fetchCall(spy: jest.SpyInstance, n = 0): { url: URL; init: RequestInit } {
  const [input, init] = spy.mock.calls[n] as [URL | string, RequestInit];
  return { url: new URL(String(input)), init };
}
