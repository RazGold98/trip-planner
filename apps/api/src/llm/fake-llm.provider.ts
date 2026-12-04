import { BadGatewayException, GatewayTimeoutException } from '@nestjs/common';
import { LlmProvider } from './llm.provider';
import type { LlmResult, ResolvedLlmRequest } from './llm.types';
import { LLM_TIMEOUT_MESSAGE, LLM_UPSTREAM_ERROR_MESSAGE } from './openrouter.provider';

export const FAKE_LLM_MODEL = 'fake/llm';
/** What the fake answers by default: a small, valid JSON object. */
export const FAKE_LLM_DEFAULT_TEXT = '{"ok":true,"source":"fake"}';

type FakeMode =
  | { kind: 'text'; text: string; finishReason: string; isDefault?: boolean }
  | { kind: 'error'; error: Error }
  | { kind: 'timeout' };

/**
 * Deterministic LLM for development and tests: no network, no quota.
 * By default it returns FAKE_LLM_DEFAULT_TEXT. Tests can switch what it answers;
 * reset() goes back to the default. Every request it receives is kept in `requests`.
 */
export class FakeLlmProvider extends LlmProvider {
  readonly requests: ResolvedLlmRequest[] = [];
  private mode: FakeMode = defaultMode();

  async complete(request: ResolvedLlmRequest): Promise<LlmResult> {
    this.requests.push(request);
    // Default mode + a search-plan request: answer with a deterministic, valid plan.
    const mode =
      this.mode.kind === 'text' && this.mode.isDefault
        ? (searchPlanAnswer(request) ?? descriptionsAnswer(request) ?? this.mode)
        : this.mode;
    if (mode.kind === 'error') throw mode.error;
    if (mode.kind === 'timeout') throw new GatewayTimeoutException(LLM_TIMEOUT_MESSAGE);
    return {
      text: mode.text,
      model: FAKE_LLM_MODEL,
      // A rough, stable count so callers can exercise usage logging.
      usage: {
        promptTokens: countWords(request.system, ...request.messages.map((m) => m.content)),
        completionTokens: countWords(mode.text),
      },
      finishReason: mode.finishReason,
    };
  }

  /** Answer with this exact text. */
  respondWithText(text: string, finishReason = 'stop'): this {
    this.mode = { kind: 'text', text, finishReason };
    return this;
  }

  /** Answer with `value` as plain JSON. */
  respondWithJson(value: unknown): this {
    return this.respondWithText(JSON.stringify(value));
  }

  /** Answer with `value` inside a ```json fence, with a line of text before it. */
  respondWithFencedJson(value: unknown): this {
    return this.respondWithText(
      `Here is the result:\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``,
    );
  }

  /** Answer with JSON that is cut off (cannot be parsed). */
  respondWithBrokenJson(): this {
    return this.respondWithText('{"ok": true, "items": [1, 2', 'length');
  }

  /** Throw this error (default: the same 502 the real provider throws). */
  failWith(error: Error = new BadGatewayException(LLM_UPSTREAM_ERROR_MESSAGE)): this {
    this.mode = { kind: 'error', error };
    return this;
  }

  /** Throw the same 504 the real provider throws on a timeout (at once, no waiting). */
  timeOut(): this {
    this.mode = { kind: 'timeout' };
    return this;
  }

  /** Back to the default answer, and forget the recorded requests. */
  reset(): this {
    this.mode = defaultMode();
    this.requests.length = 0;
    return this;
  }
}

function defaultMode(): FakeMode {
  return { kind: 'text', text: FAKE_LLM_DEFAULT_TEXT, finishReason: 'stop', isDefault: true };
}

/**
 * A search-plan request (user message JSON with task "search_plan"): one query per
 * interest (at most 4), e.g. "museums near Hotel X, Rome". Otherwise undefined.
 */
function searchPlanAnswer(request: ResolvedLlmRequest): FakeMode | undefined {
  // The facts are the first line; traveler notes may follow on later lines.
  const last = request.messages[request.messages.length - 1]?.content.split('\n')[0];
  let input: {
    task?: unknown;
    destination?: { city?: unknown };
    hotel?: unknown;
    interests?: unknown;
  };
  try {
    input = JSON.parse(last ?? '');
  } catch {
    return undefined;
  }
  if (input?.task !== 'search_plan' || !Array.isArray(input.interests)) return undefined;
  const city = typeof input.destination?.city === 'string' ? input.destination.city : '';
  const hotel = typeof input.hotel === 'string' ? input.hotel : '';
  const queries = input.interests
    .filter((interest): interest is string => typeof interest === 'string')
    .slice(0, 4)
    .map((interest) => ({
      interest,
      query: `${interest.replace(/_/g, ' ')} near ${hotel ? `${hotel}, ` : ''}${city}`.slice(0, 80),
    }));
  return { kind: 'text', text: JSON.stringify({ queries }), finishReason: 'stop' };
}

function countWords(...texts: string[]): number {
  return texts.reduce((sum, text) => sum + (text.match(/\S+/g)?.length ?? 0), 0);
}

/**
 * A descriptions request (user message JSON with task "place_descriptions"): one valid
 * sentence per place from its type and distance, e.g. "מסעדת פיצה, 247 מ' מהמלון.".
 */
function descriptionsAnswer(request: ResolvedLlmRequest): FakeMode | undefined {
  const last = request.messages[request.messages.length - 1]?.content;
  let input: { task?: unknown; places?: unknown };
  try {
    input = JSON.parse(last ?? '');
  } catch {
    return undefined;
  }
  if (input?.task !== 'place_descriptions' || !Array.isArray(input.places)) return undefined;
  const descriptions = input.places.flatMap((place: unknown) => {
    const { id, type, distance } = (place ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || typeof type !== 'string' || typeof distance !== 'string') {
      return [];
    }
    return [{ id, description: `${type}, ${distance} מהמלון.` }];
  });
  return { kind: 'text', text: JSON.stringify({ descriptions }), finishReason: 'stop' };
}
