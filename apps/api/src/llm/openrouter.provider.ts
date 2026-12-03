import {
  BadGatewayException,
  GatewayTimeoutException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { LlmQuotaService } from './llm-quota.service';
import { readLlmConfig } from './llm.config';
import { LlmProvider } from './llm.provider';
import type { LlmResult, ResolvedLlmRequest } from './llm.types';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const LLM_UPSTREAM_ERROR_MESSAGE = 'LLM provider request failed';
export const LLM_TIMEOUT_MESSAGE = 'LLM provider timed out';
export const LLM_NOT_CONFIGURED_MESSAGE = 'LLM provider is not configured';

/** Wait before the single retry (network error or 5xx). */
export const DEFAULT_RETRY_DELAY_MS = 500;

/** A content part, when content comes back as an array (only 'text' parts are used). */
type ContentPart = { type?: string; text?: unknown };

type OpenRouterResponse = {
  model?: string;
  choices?: {
    message?: Record<string, unknown> & { content?: unknown };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
  };
};

/** One attempt's outcome: a result, or whether trying again could help. */
type Attempt =
  { ok: true; result: LlmResult } | { ok: false; retryable: boolean; error: Error; detail: string };

/**
 * OpenRouter chat completions over fetch. It:
 *  - counts every HTTP attempt against LlmQuotaService (503 when the cap is reached),
 *  - times each attempt out with an AbortController (504),
 *  - retries once after a short delay on a network error or a 5xx, never on a 4xx,
 *  - never logs or returns the key, the request headers or the upstream body.
 */
export class OpenRouterProvider extends LlmProvider {
  private readonly logger = new Logger(OpenRouterProvider.name);
  private readonly key: string | undefined;
  private readonly model: string | undefined;
  private readonly timeoutMs: number;
  /** Public so tests can set 0. */
  retryDelayMs = DEFAULT_RETRY_DELAY_MS;

  constructor(
    config: ConfigService,
    private readonly quota: LlmQuotaService,
  ) {
    super();
    const settings = readLlmConfig(config);
    this.key = settings.openRouterKey;
    this.model = settings.openRouterModel;
    this.timeoutMs = settings.timeoutMs;
  }

  async complete(request: ResolvedLlmRequest): Promise<LlmResult> {
    if (!this.key || !this.model) {
      throw new ServiceUnavailableException(LLM_NOT_CONFIGURED_MESSAGE);
    }

    const body = JSON.stringify({
      model: this.model,
      messages: [{ role: 'system', content: request.system }, ...request.messages],
      temperature: request.temperature,
      max_tokens: request.maxTokens,
      // Reasoning tokens share the max_tokens budget. exclude: the model may still think,
      // but its reasoning text is left out of the response (we never use it).
      reasoning: { effort: request.reasoning, exclude: true },
      ...(request.json ? { response_format: { type: 'json_object' } } : {}),
    });

    const first = await this.attempt(body);
    if (first.ok) return first.result;
    if (!first.retryable) throw first.error;

    this.logger.warn(`openrouter: ${first.detail}, retrying once`);
    await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
    const second = await this.attempt(body);
    if (second.ok) return second.result;
    throw second.error;
  }

  private async attempt(body: string): Promise<Attempt> {
    this.quota.consume();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(OPENROUTER_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.key}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (controller.signal.aborted) {
        // A slow model would likely be slow again: no retry on timeout.
        this.logger.warn(`openrouter: timed out after ${this.timeoutMs} ms`);
        return {
          ok: false,
          retryable: false,
          error: new GatewayTimeoutException(LLM_TIMEOUT_MESSAGE),
          detail: 'timeout',
        };
      }
      // Only the error name: fetch messages and causes can include request details.
      const detail = `request failed (${(err as Error)?.name ?? 'Error'})`;
      this.logger.warn(`openrouter: ${detail}`);
      return { ok: false, retryable: true, error: this.upstreamError(), detail };
    }

    try {
      if (!res.ok) {
        // Status only. The upstream body is not logged or returned.
        this.logger.warn(`openrouter: upstream responded ${res.status}`);
        return {
          ok: false,
          retryable: res.status >= 500,
          error: this.upstreamError(),
          detail: `upstream responded ${res.status}`,
        };
      }

      let data: OpenRouterResponse;
      try {
        data = (await res.json()) as OpenRouterResponse;
      } catch (err) {
        if (controller.signal.aborted) throw err;
        this.logger.warn('openrouter: upstream sent invalid JSON');
        return { ok: false, retryable: false, error: this.upstreamError(), detail: 'invalid JSON' };
      }

      const choice = data.choices?.[0];
      const text = contentText(choice?.message?.content);
      const usage = {
        promptTokens: numberOrUndefined(data.usage?.prompt_tokens),
        completionTokens: numberOrUndefined(data.usage?.completion_tokens),
        reasoningTokens: numberOrUndefined(data.usage?.completion_tokens_details?.reasoning_tokens),
      };
      const finishReason = choice?.finish_reason ?? undefined;
      if (text === undefined) {
        // Why it is empty, without the prompt, the answer or the key. With finish_reason
        // 'length' and many reasoning tokens, thinking used up the max_tokens budget.
        const message = choice?.message;
        const keys = message && typeof message === 'object' ? Object.keys(message).join(',') : '-';
        this.logger.warn(
          `openrouter: response has no message content (finish_reason=${finishReason ?? '?'}, ` +
            `prompt_tokens=${usage.promptTokens ?? '?'}, completion_tokens=${usage.completionTokens ?? '?'}, ` +
            `reasoning_tokens=${usage.reasoningTokens ?? '?'}, message keys=[${keys}])`,
        );
        return { ok: false, retryable: false, error: this.upstreamError(), detail: 'no content' };
      }

      return {
        ok: true,
        result: {
          text,
          model: typeof data.model === 'string' && data.model ? data.model : (this.model as string),
          usage,
          finishReason,
        },
      };
    } catch {
      // The body read was cut off by the timeout.
      this.logger.warn(`openrouter: timed out after ${this.timeoutMs} ms`);
      return {
        ok: false,
        retryable: false,
        error: new GatewayTimeoutException(LLM_TIMEOUT_MESSAGE),
        detail: 'timeout',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private upstreamError(): BadGatewayException {
    return new BadGatewayException(LLM_UPSTREAM_ERROR_MESSAGE);
  }
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * The answer text: a string, or the 'text' parts of a content array joined together.
 * undefined when there is no text (null, missing, empty or only whitespace).
 */
function contentText(content: unknown): string | undefined {
  let text: string | undefined;
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .filter(
        (part): part is { type: 'text'; text: string } =>
          !!part &&
          typeof part === 'object' &&
          (part as ContentPart).type === 'text' &&
          typeof (part as ContentPart).text === 'string',
      )
      .map((part) => part.text)
      .join('');
  }
  return text !== undefined && text.trim() !== '' ? text : undefined;
}
