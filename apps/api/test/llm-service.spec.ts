import {
  BadGatewayException,
  BadRequestException,
  GatewayTimeoutException,
  Logger,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { validateEnv } from '../src/config/env.validation';
import {
  FAKE_LLM_DEFAULT_TEXT,
  FAKE_LLM_MODEL,
  FakeLlmProvider,
} from '../src/llm/fake-llm.provider';
import { readLlmConfig } from '../src/llm/llm.config';
import { LlmModule } from '../src/llm/llm.module';
import { LlmProvider } from '../src/llm/llm.provider';
import { LlmService } from '../src/llm/llm.service';
import { OpenRouterProvider } from '../src/llm/openrouter.provider';
import { mockFetch, stubConfig } from './utils/google-test-helpers';

const ask = { system: 'sys', messages: [{ role: 'user' as const, content: 'hello there' }] };

function build(env: Record<string, string> = {}) {
  const fake = new FakeLlmProvider();
  return { fake, llm: new LlmService(fake, stubConfig(env)) };
}

describe('LlmService with FakeLlmProvider (unit)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('returns the canned JSON by default, with no network call', async () => {
    const fetchSpy = mockFetch();
    const { llm } = build();
    const result = await llm.complete(ask);
    expect(result).toEqual({
      text: FAKE_LLM_DEFAULT_TEXT,
      model: FAKE_LLM_MODEL,
      usage: { promptTokens: 3, completionTokens: 1 },
      finishReason: 'stop',
    });
    expect(JSON.parse(result.text)).toEqual({ ok: true, source: 'fake' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('applies the defaults: temperature 0.2, max tokens 800, json false, reasoning low', async () => {
    const { fake, llm } = build();
    await llm.complete(ask);
    expect(fake.requests[0]).toEqual({
      ...ask,
      temperature: 0.2,
      maxTokens: 800,
      json: false,
      reasoning: 'low',
    });
  });

  it('takes the reasoning default from LLM_REASONING_EFFORT, and a request can override it', async () => {
    const { fake, llm } = build({ LLM_REASONING_EFFORT: 'none' });
    await llm.complete(ask);
    await llm.complete({ ...ask, reasoning: 'minimal' });
    expect(fake.requests.map((r) => r.reasoning)).toEqual(['none', 'minimal']);
  });

  it('passes temperature and json through, and caps maxTokens at LLM_MAX_OUTPUT_TOKENS', async () => {
    const { fake, llm } = build({ LLM_MAX_OUTPUT_TOKENS: '500' });
    await llm.complete({ ...ask, temperature: 0, maxTokens: 2000, json: true });
    await llm.complete({ ...ask, maxTokens: 100 });
    expect(fake.requests[0]).toMatchObject({ temperature: 0, maxTokens: 500, json: true });
    expect(fake.requests[1]).toMatchObject({ maxTokens: 100 });
  });

  it.each([
    ['no messages', { ...ask, messages: [] }],
    ['temperature above 2', { ...ask, temperature: 3 }],
    ['maxTokens 0', { ...ask, maxTokens: 0 }],
    ['an unknown reasoning effort', { ...ask, reasoning: 'extreme' as 'low' }],
  ])('rejects %s with a 400 before calling the provider', async (_label, bad) => {
    const { fake, llm } = build();
    await expect(llm.complete(bad)).rejects.toBeInstanceOf(BadRequestException);
    expect(fake.requests).toHaveLength(0);
  });

  it('logs token counts at debug level only, never the prompt or the answer', async () => {
    const debug = jest.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { fake, llm } = build();
    fake.respondWithText('secret answer');
    await llm.complete({ ...ask, system: 'secret prompt' });

    expect(log).not.toHaveBeenCalled();
    expect(debug).toHaveBeenCalledTimes(1);
    const line = String(debug.mock.calls[0][0]);
    expect(line).toContain('prompt=4');
    expect(line).toContain('completion=2');
    expect(line).not.toMatch(/secret/);
  });

  describe('fake answers', () => {
    it('text', async () => {
      const { fake, llm } = build();
      fake.respondWithText('plain words');
      await expect(llm.complete(ask)).resolves.toMatchObject({ text: 'plain words' });
    });

    it('plain JSON', async () => {
      const { fake, llm } = build();
      fake.respondWithJson({ a: 1 });
      await expect(llm.complete(ask)).resolves.toMatchObject({ text: '{"a":1}' });
    });

    it('fenced JSON with text before it', async () => {
      const { fake, llm } = build();
      fake.respondWithFencedJson({ a: 1 });
      const { text } = await llm.complete(ask);
      expect(text).toMatch(/^Here is the result:\n```json\n/);
      expect(text).toContain('"a": 1');
      expect(text.endsWith('```')).toBe(true);
    });

    it('broken JSON, cut off with finish reason "length"', async () => {
      const { fake, llm } = build();
      fake.respondWithBrokenJson();
      const result = await llm.complete(ask);
      expect(() => JSON.parse(result.text)).toThrow();
      expect(result.finishReason).toBe('length');
    });

    it('an error (502 by default, or the given one)', async () => {
      const { fake, llm } = build();
      fake.failWith();
      await expect(llm.complete(ask)).rejects.toBeInstanceOf(BadGatewayException);
      fake.failWith(new Error('custom'));
      await expect(llm.complete(ask)).rejects.toThrow('custom');
    });

    it('a timeout (504, at once)', async () => {
      const { fake, llm } = build();
      fake.timeOut();
      await expect(llm.complete(ask)).rejects.toBeInstanceOf(GatewayTimeoutException);
    });

    it('reset() goes back to the default answer and clears the requests', async () => {
      const { fake, llm } = build();
      fake.timeOut();
      await expect(llm.complete(ask)).rejects.toThrow();
      fake.reset();
      expect(fake.requests).toHaveLength(0);
      await expect(llm.complete(ask)).resolves.toMatchObject({ text: FAKE_LLM_DEFAULT_TEXT });
    });
  });
});

describe('LlmModule provider selection (unit)', () => {
  const resolve = (values: Record<string, string>) =>
    Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, load: [() => values] }),
        LlmModule,
      ],
    }).compile();

  it('uses the fake provider by default and exports LlmService', async () => {
    const moduleRef = await resolve({});
    expect(moduleRef.get(LlmProvider)).toBeInstanceOf(FakeLlmProvider);
    expect(moduleRef.get(LlmService)).toBeInstanceOf(LlmService);
  });

  it('uses OpenRouter when LLM_PROVIDER=openrouter', async () => {
    const moduleRef = await resolve({
      LLM_PROVIDER: 'openrouter',
      OPENROUTER_API_KEY: 'sk-or-test-key-not-real',
      OPENROUTER_MODEL: 'test-vendor/test-model',
    });
    expect(moduleRef.get(LlmProvider)).toBeInstanceOf(OpenRouterProvider);
  });
});

describe('LLM env validation (unit)', () => {
  const base = { MONGODB_URI: 'mongodb://localhost/test', JWT_SECRET: 'secret' };

  it('accepts no LLM settings (fake by default)', () => {
    expect(() => validateEnv(base)).not.toThrow();
  });

  it('rejects an unknown LLM_PROVIDER', () => {
    expect(() => validateEnv({ ...base, LLM_PROVIDER: 'openai' })).toThrow(/LLM_PROVIDER/);
  });

  it('fails fast when openrouter has no model, naming the variable', () => {
    expect(() =>
      validateEnv({ ...base, LLM_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'sk-or-x' }),
    ).toThrow(/OPENROUTER_MODEL/);
  });

  it('fails fast when openrouter has no key, without printing any value', () => {
    let message = '';
    try {
      validateEnv({ ...base, LLM_PROVIDER: 'openrouter', OPENROUTER_MODEL: 'vendor/model' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/OPENROUTER_API_KEY/);
    expect(message).not.toContain('vendor/model');
  });

  it('accepts the OpenRouter efforts in LLM_REASONING_EFFORT and rejects others', () => {
    for (const effort of ['none', 'minimal', 'low', 'medium', 'high']) {
      expect(() => validateEnv({ ...base, LLM_REASONING_EFFORT: effort })).not.toThrow();
    }
    expect(() => validateEnv({ ...base, LLM_REASONING_EFFORT: 'off' })).toThrow(
      /LLM_REASONING_EFFORT/,
    );
  });

  it.each([
    'LLM_MAX_REQUESTS_PER_DAY',
    'LLM_BOT_MAX_REQUESTS_PER_DAY',
    'LLM_TIMEOUT_MS',
    'LLM_MAX_OUTPUT_TOKENS',
  ])('rejects a non-positive %s', (key) => {
    expect(() => validateEnv({ ...base, [key]: '0' })).toThrow(new RegExp(key));
    expect(() => validateEnv({ ...base, [key]: 'abc' })).toThrow(new RegExp(key));
  });
});

describe('LLM_BOT_MAX_REQUESTS_PER_DAY', () => {
  const base = { MONGODB_URI: 'mongodb://localhost/test', JWT_SECRET: 'secret' };
  it('defaults to 200 and reads a positive whole number', () => {
    expect(readLlmConfig(stubConfig()).botMaxRequestsPerDay).toBe(200);
    expect(
      readLlmConfig(stubConfig({ LLM_BOT_MAX_REQUESTS_PER_DAY: '15' })).botMaxRequestsPerDay,
    ).toBe(15);
    expect(() => validateEnv({ ...base, LLM_BOT_MAX_REQUESTS_PER_DAY: '15' })).not.toThrow();
  });
});
