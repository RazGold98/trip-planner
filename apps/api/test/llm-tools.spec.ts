import { Logger } from '@nestjs/common';
import { FAKE_AGENT_TEXT, FakeLlmProvider } from '../src/llm/fake-llm.provider';
import { LlmQuotaService } from '../src/llm/llm-quota.service';
import { LlmService } from '../src/llm/llm.service';
import type { ResolvedLlmToolRequest } from '../src/llm/llm.types';
import { OpenRouterProvider, readToolAnswer } from '../src/llm/openrouter.provider';
import { fetchBodies, jsonResponse, mockFetch, stubConfig } from './utils/google-test-helpers';

const KEY = 'sk-or-test-key-not-real';
const env = { LLM_PROVIDER: 'openrouter', OPENROUTER_API_KEY: KEY, OPENROUTER_MODEL: 'test/model' };

const toolRequest = (overrides: Partial<ResolvedLlmToolRequest> = {}): ResolvedLlmToolRequest => ({
  system: 'You are a guide.',
  messages: [{ role: 'user', content: 'מה יש לי מחר?' }],
  tools: [{ name: 'get_schedule', description: 'The schedule', parameters: { type: 'object' } }],
  toolChoice: 'auto',
  temperature: 0.2,
  maxTokens: 800,
  reasoning: 'low',
  ...overrides,
});

const usage = { promptTokens: 1, completionTokens: 1 };

describe('readToolAnswer (OpenRouter tool-call parsing)', () => {
  it('reads tool calls with their id, name and raw arguments', () => {
    const result = readToolAnswer(
      {
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              content: null,
              tool_calls: [
                {
                  id: 'call_a',
                  type: 'function',
                  function: { name: 'get_schedule', arguments: '{"dayIndex":1}' },
                },
              ],
            },
          },
        ],
      },
      usage,
      'm',
    );
    expect(result).toEqual({
      type: 'tool_calls',
      calls: [{ id: 'call_a', name: 'get_schedule', arguments: '{"dayIndex":1}' }],
      model: 'm',
      usage,
      finishReason: 'tool_calls',
    });
  });

  it('is lenient on shape: missing id or name, object or missing arguments', () => {
    const result = readToolAnswer(
      {
        choices: [
          {
            message: {
              content: 'רגע, בודק',
              tool_calls: [
                { function: { name: 'get_place_info', arguments: { placeId: 'x' } } },
                { id: 'c2', function: {} },
                'garbage',
              ],
            },
          },
        ],
      },
      usage,
      'm',
    );
    expect(result).toMatchObject({
      type: 'tool_calls',
      text: 'רגע, בודק',
      calls: [
        { id: 'call_0', name: 'get_place_info', arguments: '{"placeId":"x"}' },
        { id: 'c2', name: '', arguments: '' },
        { id: 'call_2', name: '', arguments: '' },
      ],
    });
  });

  it('reads a text answer, and nothing when there is neither text nor calls', () => {
    expect(
      readToolAnswer({ choices: [{ message: { content: 'שלום' } }] }, usage, 'm'),
    ).toMatchObject({
      type: 'text',
      text: 'שלום',
    });
    expect(
      readToolAnswer({ choices: [{ message: { content: '  ', tool_calls: [] } }] }, usage, 'm'),
    ).toBeUndefined();
    expect(readToolAnswer({}, usage, 'm')).toBeUndefined();
  });
});

describe('OpenRouterProvider.chatWithTools', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  const build = () => {
    const config = stubConfig(env);
    const quota = new LlmQuotaService(config);
    const provider = new OpenRouterProvider(config, quota);
    provider.retryDelayMs = 0;
    return { provider, quota };
  };

  it('sends tools, tool_choice, the reasoning effort and the conversation in OpenAI format', async () => {
    const spy = mockFetch(
      jsonResponse({ model: 'test/model', choices: [{ message: { content: 'מחר יש מוזיאון' } }] }),
    );
    const { provider, quota } = build();
    const result = await provider.chatWithTools(
      toolRequest({
        toolChoice: 'none',
        messages: [
          { role: 'user', content: 'q' },
          {
            role: 'assistant',
            content: null,
            toolCalls: [{ id: 'c1', name: 'get_schedule', arguments: '{}' }],
          },
          { role: 'tool', toolCallId: 'c1', content: '{"ok":true}' },
        ],
      }),
    );
    expect(result).toMatchObject({ type: 'text', text: 'מחר יש מוזיאון' });
    const [body] = fetchBodies(spy);
    expect(body).toMatchObject({
      model: 'test/model',
      tool_choice: 'none',
      reasoning: { effort: 'low', exclude: true },
      tools: [
        { type: 'function', function: { name: 'get_schedule', parameters: { type: 'object' } } },
      ],
      messages: [
        { role: 'system', content: 'You are a guide.' },
        { role: 'user', content: 'q' },
        {
          role: 'assistant',
          content: null,
          tool_calls: [
            { id: 'c1', type: 'function', function: { name: 'get_schedule', arguments: '{}' } },
          ],
        },
        { role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' },
      ],
    });
    expect(body).not.toHaveProperty('response_format');
    // Every attempt counts against the app-wide quota.
    expect(quota.used).toBe(1);
  });

  it('retries once on a 5xx (both attempts counted), and fails with 502 on an empty answer', async () => {
    mockFetch(jsonResponse({}, 500), jsonResponse({ choices: [{ message: { content: null } }] }));
    const { provider, quota } = build();
    await expect(provider.chatWithTools(toolRequest())).rejects.toMatchObject({ status: 502 });
    expect(quota.used).toBe(2);
  });

  it('never puts the key in an error', async () => {
    mockFetch(jsonResponse({ error: KEY }, 400));
    const { provider } = build();
    const error = await provider.chatWithTools(toolRequest()).catch((err: Error) => err);
    expect(JSON.stringify(error)).not.toContain(KEY);
    expect(String(error)).not.toContain(KEY);
  });
});

describe('FakeLlmProvider.chatWithTools', () => {
  it('answers the scripted steps in order, then its default (get_schedule, then text)', async () => {
    const fake = new FakeLlmProvider().scriptTools(
      { type: 'tool_calls', calls: [{ name: 'search_nearby', arguments: { query: 'pizza' } }] },
      { type: 'tool_calls', calls: [{ name: 'x', arguments: '{broken' }] },
      { type: 'text', text: 'סיימתי' },
    );
    const first = await fake.chatWithTools(toolRequest());
    expect(first).toMatchObject({
      type: 'tool_calls',
      calls: [{ name: 'search_nearby', arguments: '{"query":"pizza"}' }],
    });
    expect(await fake.chatWithTools(toolRequest())).toMatchObject({
      calls: [{ name: 'x', arguments: '{broken' }],
    });
    expect(await fake.chatWithTools(toolRequest())).toMatchObject({ type: 'text', text: 'סיימתי' });
    expect(await fake.chatWithTools(toolRequest())).toMatchObject({
      type: 'tool_calls',
      calls: [{ name: 'get_schedule', arguments: '{}' }],
    });
    expect(
      await fake.chatWithTools(
        toolRequest({ messages: [{ role: 'tool', toolCallId: 'a', content: '{}' }] }),
      ),
    ).toMatchObject({ type: 'text', text: FAKE_AGENT_TEXT });
    expect(fake.toolRequests).toHaveLength(5);
  });

  it('throws scripted errors and the failWith() error', async () => {
    const fake = new FakeLlmProvider().scriptTools({ type: 'error' });
    await expect(fake.chatWithTools(toolRequest())).rejects.toMatchObject({ status: 502 });
    fake.failWith(new Error('down'));
    await expect(fake.chatWithTools(toolRequest())).rejects.toThrow('down');
    fake.reset();
    expect(fake.toolRequests).toHaveLength(0);
  });
});

describe('LlmService.chatWithTools', () => {
  it('applies the defaults (tool choice auto, temperature, token cap, reasoning)', async () => {
    const fake = new FakeLlmProvider();
    const service = new LlmService(fake, stubConfig({ LLM_MAX_OUTPUT_TOKENS: '300' }));
    await service.chatWithTools({
      system: 's',
      messages: [{ role: 'user', content: 'q' }],
      tools: [],
      maxTokens: 5000,
    });
    expect(fake.toolRequests[0]).toMatchObject({
      toolChoice: 'auto',
      temperature: 0.2,
      maxTokens: 300,
      reasoning: 'low',
    });
  });

  it('refuses a request without messages', async () => {
    const service = new LlmService(new FakeLlmProvider(), stubConfig());
    await expect(
      service.chatWithTools({ system: 's', messages: [], tools: [] }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
