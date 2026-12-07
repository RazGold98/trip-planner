import type { ConfigService } from '@nestjs/config';
import { LLM_REASONING_EFFORTS, type LlmReasoningEffort } from './llm.types';

export const LLM_PROVIDERS = ['fake', 'openrouter'] as const;
export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

export const DEFAULT_LLM_MAX_REQUESTS_PER_DAY = 100;
/** The Telegram bot's own daily cap on LLM calls (on top of LLM_MAX_REQUESTS_PER_DAY). */
export const DEFAULT_LLM_BOT_MAX_REQUESTS_PER_DAY = 200;
export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
export const DEFAULT_LLM_MAX_OUTPUT_TOKENS = 800;
export const DEFAULT_LLM_TEMPERATURE = 0.2;
/** Little thinking by default: our tasks are short JSON answers. */
export const DEFAULT_LLM_REASONING_EFFORT: LlmReasoningEffort = 'low';

/** LLM settings read from env, with defaults. env.validation.ts has already checked them. */
export type LlmConfig = {
  provider: LlmProviderName;
  /** Never log this. */
  openRouterKey: string | undefined;
  /** No default: required when provider is 'openrouter' (checked at startup). */
  openRouterModel: string | undefined;
  maxRequestsPerDay: number;
  /** LLM_BOT_MAX_REQUESTS_PER_DAY: every LLM call of the Telegram agent. */
  botMaxRequestsPerDay: number;
  timeoutMs: number;
  maxOutputTokens: number;
  reasoningEffort: LlmReasoningEffort;
};

function positiveInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function readLlmConfig(config: ConfigService): LlmConfig {
  const provider = config.get<string>('LLM_PROVIDER')?.trim() || 'fake';
  return {
    provider: provider === 'openrouter' ? 'openrouter' : 'fake',
    openRouterKey: config.get<string>('OPENROUTER_API_KEY')?.trim() || undefined,
    openRouterModel: config.get<string>('OPENROUTER_MODEL')?.trim() || undefined,
    maxRequestsPerDay: positiveInt(
      config.get('LLM_MAX_REQUESTS_PER_DAY'),
      DEFAULT_LLM_MAX_REQUESTS_PER_DAY,
    ),
    botMaxRequestsPerDay: positiveInt(
      config.get('LLM_BOT_MAX_REQUESTS_PER_DAY'),
      DEFAULT_LLM_BOT_MAX_REQUESTS_PER_DAY,
    ),
    timeoutMs: positiveInt(config.get('LLM_TIMEOUT_MS'), DEFAULT_LLM_TIMEOUT_MS),
    maxOutputTokens: positiveInt(
      config.get('LLM_MAX_OUTPUT_TOKENS'),
      DEFAULT_LLM_MAX_OUTPUT_TOKENS,
    ),
    reasoningEffort: reasoningEffort(config.get('LLM_REASONING_EFFORT')),
  };
}

function reasoningEffort(value: unknown): LlmReasoningEffort {
  const effort = typeof value === 'string' ? value.trim() : '';
  return (LLM_REASONING_EFFORTS as readonly string[]).includes(effort)
    ? (effort as LlmReasoningEffort)
    : DEFAULT_LLM_REASONING_EFFORT;
}
