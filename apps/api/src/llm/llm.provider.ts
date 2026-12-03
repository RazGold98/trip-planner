import type { LlmResult, ResolvedLlmRequest } from './llm.types';

/**
 * Contract for any LLM backend (fake, OpenRouter...). The abstract class is the
 * Nest injection token. Other modules use LlmService, not a provider directly.
 */
export abstract class LlmProvider {
  /**
   * One completion. Errors are Nest HTTP exceptions:
   * 502 upstream failure, 503 daily cap reached or not configured, 504 timeout.
   */
  abstract complete(request: ResolvedLlmRequest): Promise<LlmResult>;
}
