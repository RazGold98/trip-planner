import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { LLM_QUOTA_REACHED_MESSAGE, LlmQuotaService } from '../src/llm/llm-quota.service';
import type { ResolvedLlmRequest } from '../src/llm/llm.types';
import {
  LLM_NOT_CONFIGURED_MESSAGE,
  LLM_TIMEOUT_MESSAGE,
  LLM_UPSTREAM_ERROR_MESSAGE,
  OPENROUTER_URL,
  OpenRouterProvider,
} from '../src/llm/openrouter.provider';
import { fetchCall, jsonResponse, mockFetch, stubConfig } from './utils/google-test-helpers';

/** Obviously fake key; the tests check it never shows up in logs or errors. */
const TEST_OPENROUTER_KEY = 'sk-or-test-key-not-real';
const TEST_MODEL = 'test-vendor/test-model';
const UPSTREAM_SECRET_BODY = 'upstream-detail-that-must-not-leak';

const baseEnv = {
  LLM_PROVIDER: 'openrouter',
  OPENROUTER_API_KEY: TEST_OPENROUTER_KEY,
  OPENROUTER_MODEL: TEST_MODEL,
};

function build(env: Record<string, string> = {}) {
  const config = stubConfig({ ...baseEnv, ...env });
  const quota = new LlmQuotaService(config);
  const provider = new OpenRouterProvider(config, quota);
  provider.retryDelayMs = 0;
  return { provider, quota };
}

const request = (overrides: Partial<ResolvedLlmRequest> = {}): ResolvedLlmRequest => ({
  system: 'You plan trips.',
  messages: [{ role: 'user', content: 'Hi' }],
  temperature: 0.2,
  maxTokens: 300,
  json: false,
  reasoning: 'low',
  ...overrides,
});

const okBody = (content: string | null = 'Hello') => ({
  id: 'gen-1',
  model: 'test-vendor/test-model-2026',
  choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
  usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
});

async function caught(promise: Promise<unknown>): Promise<HttpException> {
  try {
    await promise;
  } catch (err) {
    return err as HttpException;
  }
  throw new Error('expected the call to fail');
}

/** Every string any Logger method was called with, in this test. */
function loggedText(spies: jest.SpyInstance[]): string {
  return spies.flatMap((spy) => spy.mock.calls.flat().map((part) => String(part))).join('\n');
}

describe('OpenRouterProvider (unit, mocked fetch)', () => {
  let logSpies: jest.SpyInstance[];

  beforeEach(() => {
    logSpies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((method) =>
      jest.spyOn(Logger.prototype, method).mockImplementation(() => undefined),
    );
  });

  afterEach(() => {
    // Nothing logged in any test may contain the key or the upstream body.
    const logs = loggedText(logSpies);
    expect(logs).not.toContain(TEST_OPENROUTER_KEY);
    expect(logs).not.toContain(UPSTREAM_SECRET_BODY);
    jest.restoreAllMocks();
  });

  describe('request shape', () => {
    it('POSTs the chat completions URL with the bearer key, model, messages and limits', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody()));
      await build().provider.complete(request());

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const { url, init } = fetchCall(fetchSpy);
      expect(url.toString()).toBe(OPENROUTER_URL);
      expect(init.method).toBe('POST');
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.headers).toEqual({
        Authorization: `Bearer ${TEST_OPENROUTER_KEY}`,
        'Content-Type': 'application/json',
      });
      expect(JSON.parse(String(init.body))).toEqual({
        model: TEST_MODEL,
        messages: [
          { role: 'system', content: 'You plan trips.' },
          { role: 'user', content: 'Hi' },
        ],
        temperature: 0.2,
        max_tokens: 300,
        reasoning: { effort: 'low', exclude: true },
      });
    });

    it('sends the requested reasoning effort (e.g. none or minimal)', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody()), jsonResponse(okBody()));
      const { provider } = build();
      await provider.complete(request({ reasoning: 'none' }));
      await provider.complete(request({ reasoning: 'minimal' }));
      const bodies = fetchSpy.mock.calls.map(([, init]) =>
        JSON.parse(String((init as RequestInit).body)),
      );
      expect(bodies.map((b) => b.reasoning)).toEqual([
        { effort: 'none', exclude: true },
        { effort: 'minimal', exclude: true },
      ]);
    });

    it('adds response_format json_object only when json is true', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody('{}')), jsonResponse(okBody('{}')));
      const { provider } = build();
      await provider.complete(request({ json: true }));
      await provider.complete(request({ json: false }));

      const [withJson, withoutJson] = fetchSpy.mock.calls.map(([, init]) =>
        JSON.parse(String((init as RequestInit).body)),
      );
      expect(withJson.response_format).toEqual({ type: 'json_object' });
      expect(withoutJson).not.toHaveProperty('response_format');
    });

    it('keeps earlier turns in order after the system message', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody()));
      await build().provider.complete(
        request({
          messages: [
            { role: 'user', content: 'a' },
            { role: 'assistant', content: 'b' },
            { role: 'user', content: 'c' },
          ],
        }),
      );
      const body = JSON.parse(String(fetchCall(fetchSpy).init.body));
      expect(body.messages.map((m: { content: string }) => m.content)).toEqual([
        'You plan trips.',
        'a',
        'b',
        'c',
      ]);
    });
  });

  describe('result parsing', () => {
    it('returns text, the model OpenRouter reports, usage and finish reason', async () => {
      mockFetch(jsonResponse(okBody('Hello there')));
      await expect(build().provider.complete(request())).resolves.toEqual({
        text: 'Hello there',
        model: 'test-vendor/test-model-2026',
        usage: { promptTokens: 12, completionTokens: 3, reasoningTokens: undefined },
        finishReason: 'stop',
      });
    });

    it('reads reasoning tokens from completion_tokens_details', async () => {
      mockFetch(
        jsonResponse({
          ...okBody('OK'),
          usage: {
            prompt_tokens: 20,
            completion_tokens: 90,
            completion_tokens_details: { reasoning_tokens: 88 },
          },
        }),
      );
      await expect(build().provider.complete(request())).resolves.toMatchObject({
        text: 'OK',
        usage: { promptTokens: 20, completionTokens: 90, reasoningTokens: 88 },
      });
    });

    it('joins the text parts when content is an array of parts', async () => {
      mockFetch(
        jsonResponse({
          ...okBody(null),
          choices: [
            {
              message: {
                content: [
                  { type: 'text', text: '{"a":' },
                  { type: 'image_url', image_url: { url: 'https://example.com/x.png' } },
                  { type: 'text', text: '1}' },
                  { type: 'text', text: 42 },
                  null,
                ],
              },
              finish_reason: 'stop',
            },
          ],
        }),
      );
      await expect(build().provider.complete(request())).resolves.toMatchObject({
        text: '{"a":1}',
      });
    });

    it('is a 502 when content is empty because reasoning used the whole budget, and logs why', async () => {
      const warn = logSpies[1];
      const fetchSpy = mockFetch(
        jsonResponse({
          model: TEST_MODEL,
          choices: [
            {
              message: { role: 'assistant', content: '', reasoning: 'secret thinking text' },
              finish_reason: 'length',
            },
          ],
          usage: {
            prompt_tokens: 18,
            completion_tokens: 16,
            completion_tokens_details: { reasoning_tokens: 16 },
          },
        }),
      );
      const err = await caught(
        build().provider.complete(request({ system: 'secret prompt text' })),
      );
      expect(err).toBeInstanceOf(BadGatewayException);
      expect(fetchSpy).toHaveBeenCalledTimes(1);

      const line = warn.mock.calls.map(([m]) => String(m)).join('\n');
      expect(line).toContain('no message content');
      expect(line).toContain('finish_reason=length');
      expect(line).toContain('prompt_tokens=18');
      expect(line).toContain('completion_tokens=16');
      expect(line).toContain('reasoning_tokens=16');
      expect(line).toContain('message keys=[role,content,reasoning]');
      expect(line).not.toMatch(/secret/);
    });

    it.each([
      ['whitespace only', '  \n '],
      ['an array with no text parts', [{ type: 'image_url' }]],
      ['a number', 5],
    ])('is a 502 when content is %s', async (_label, content) => {
      mockFetch(
        jsonResponse({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: {} }),
      );
      await expect(build().provider.complete(request())).rejects.toBeInstanceOf(
        BadGatewayException,
      );
    });

    it('falls back to the configured model and leaves missing usage undefined', async () => {
      mockFetch(
        jsonResponse({ choices: [{ message: { content: 'x' } }], usage: { prompt_tokens: 'n' } }),
      );
      await expect(build().provider.complete(request())).resolves.toEqual({
        text: 'x',
        model: TEST_MODEL,
        usage: { promptTokens: undefined, completionTokens: undefined, reasoningTokens: undefined },
        finishReason: undefined,
      });
    });

    it('is a 502 when the answer has no message content', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody(null)));
      const err = await caught(build().provider.complete(request()));
      expect(err).toBeInstanceOf(BadGatewayException);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('is a 502 when the body is not JSON', async () => {
      mockFetch(new Response(`<html>${UPSTREAM_SECRET_BODY}</html>`, { status: 200 }));
      const err = await caught(build().provider.complete(request()));
      expect(err).toBeInstanceOf(BadGatewayException);
      expect(JSON.stringify(err.getResponse())).not.toContain(UPSTREAM_SECRET_BODY);
    });
  });

  describe('retries and error mapping', () => {
    it('retries once on a 5xx and returns the second answer', async () => {
      const fetchSpy = mockFetch(
        jsonResponse({ error: { message: UPSTREAM_SECRET_BODY } }, 503),
        jsonResponse(okBody('second')),
      );
      const { provider, quota } = build();
      await expect(provider.complete(request())).resolves.toMatchObject({ text: 'second' });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(quota.used).toBe(2);
    });

    it('retries once on a network error', async () => {
      const fetchSpy = mockFetch(new TypeError('fetch failed'), jsonResponse(okBody('ok')));
      await expect(build().provider.complete(request())).resolves.toMatchObject({ text: 'ok' });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('gives up after one retry with a 502 that holds no upstream detail', async () => {
      const fetchSpy = mockFetch(
        jsonResponse({ error: { message: UPSTREAM_SECRET_BODY } }, 500),
        jsonResponse({ error: { message: UPSTREAM_SECRET_BODY } }, 502),
      );
      const err = await caught(build().provider.complete(request()));
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(err).toBeInstanceOf(BadGatewayException);
      expect(err.getStatus()).toBe(502);
      expect(err.message).toBe(LLM_UPSTREAM_ERROR_MESSAGE);
      const response = JSON.stringify(err.getResponse());
      expect(response).not.toContain(UPSTREAM_SECRET_BODY);
      expect(response).not.toContain(TEST_OPENROUTER_KEY);
    });

    it.each([400, 401, 402, 404, 429])('does not retry a %i and answers 502', async (status) => {
      const fetchSpy = mockFetch(
        jsonResponse({ error: { message: UPSTREAM_SECRET_BODY } }, status),
      );
      const err = await caught(build().provider.complete(request()));
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(err).toBeInstanceOf(BadGatewayException);
      expect(JSON.stringify(err.getResponse())).not.toContain(UPSTREAM_SECRET_BODY);
    });

    it('times out with a 504 and does not retry', async () => {
      // A fetch that never answers, but stops when its signal is aborted.
      const fetchSpy = jest
        .spyOn(globalThis, 'fetch')
        .mockImplementation(
          (_input, init) =>
            new Promise((_resolve, reject) =>
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('aborted', 'AbortError')),
              ),
            ),
        );
      const err = await caught(build({ LLM_TIMEOUT_MS: '20' }).provider.complete(request()));
      expect(err).toBeInstanceOf(GatewayTimeoutException);
      expect(err.getStatus()).toBe(504);
      expect(err.message).toBe(LLM_TIMEOUT_MESSAGE);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('is a 503 without any request when the key or model is missing', async () => {
      const fetchSpy = mockFetch();
      const config = stubConfig({ LLM_PROVIDER: 'openrouter', OPENROUTER_MODEL: TEST_MODEL });
      const provider = new OpenRouterProvider(config, new LlmQuotaService(config));
      const err = await caught(provider.complete(request()));
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.message).toBe(LLM_NOT_CONFIGURED_MESSAGE);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('daily quota', () => {
    it('counts each real request and answers 503 once the cap is used, without calling fetch', async () => {
      const fetchSpy = mockFetch(jsonResponse(okBody()), jsonResponse(okBody()));
      const { provider, quota } = build({ LLM_MAX_REQUESTS_PER_DAY: '2' });
      await provider.complete(request());
      await provider.complete(request());
      expect(quota.used).toBe(2);

      const err = await caught(provider.complete(request()));
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(err.getStatus()).toBe(503);
      expect(err.message).toBe(LLM_QUOTA_REACHED_MESSAGE);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it('stops a retry that would go over the cap with a 503', async () => {
      const fetchSpy = mockFetch(jsonResponse({}, 500));
      const err = await caught(
        build({ LLM_MAX_REQUESTS_PER_DAY: '1' }).provider.complete(request()),
      );
      expect(err).toBeInstanceOf(ServiceUnavailableException);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe('LlmQuotaService (unit)', () => {
  afterEach(() => jest.useRealTimers());

  it('defaults to 100 per day', () => {
    expect(new LlmQuotaService(stubConfig()).limit).toBe(100);
  });

  it('resets at 00:00 UTC', () => {
    jest.useFakeTimers({ now: new Date('2026-12-03T23:59:00Z') });
    const quota = new LlmQuotaService(stubConfig({ LLM_MAX_REQUESTS_PER_DAY: '1' }));
    quota.consume();
    expect(() => quota.consume()).toThrow(ServiceUnavailableException);

    jest.setSystemTime(new Date('2026-12-04T00:00:01Z'));
    expect(quota.used).toBe(0);
    expect(() => quota.consume()).not.toThrow();
  });
});
