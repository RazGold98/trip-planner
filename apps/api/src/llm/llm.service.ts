import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_LLM_TEMPERATURE, readLlmConfig } from './llm.config';
import { LlmProvider } from './llm.provider';
import {
  LLM_REASONING_EFFORTS,
  type LlmReasoningEffort,
  type LlmRequest,
  type LlmResult,
  type LlmToolRequest,
  type LlmToolResult,
  type ResolvedLlmRequest,
  type ResolvedLlmToolRequest,
} from './llm.types';

/**
 * The one entry point other modules use for LLM calls. It applies the defaults
 * (temperature 0.2, max tokens from LLM_MAX_OUTPUT_TOKENS), checks the request,
 * and logs token usage at debug level. The provider (fake or OpenRouter) is
 * chosen by LLM_PROVIDER in LlmModule.
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly maxOutputTokens: number;
  private readonly reasoningEffort: LlmReasoningEffort;

  constructor(
    private readonly provider: LlmProvider,
    config: ConfigService,
  ) {
    const settings = readLlmConfig(config);
    this.maxOutputTokens = settings.maxOutputTokens;
    this.reasoningEffort = settings.reasoningEffort;
  }

  async complete(request: LlmRequest): Promise<LlmResult> {
    const resolved = this.resolve(request);
    const result = await this.provider.complete(resolved);
    // Counts only: never the prompt or the answer.
    this.logger.debug(
      `llm usage: model=${result.model} prompt=${result.usage.promptTokens ?? '?'} ` +
        `completion=${result.usage.completionTokens ?? '?'} ` +
        `reasoning=${result.usage.reasoningTokens ?? '?'} finish=${result.finishReason ?? '?'}`,
    );
    return result;
  }

  /**
   * One step of a tool-using conversation: the model answers with text or asks for tool
   * calls. The caller runs the tools (checking every argument) and calls again.
   */
  async chatWithTools(request: LlmToolRequest): Promise<LlmToolResult> {
    if (!request.messages?.length) {
      throw new BadRequestException('LLM request needs at least one message');
    }
    const resolved: ResolvedLlmToolRequest = {
      system: request.system,
      messages: request.messages,
      tools: request.tools,
      toolChoice: request.toolChoice ?? 'auto',
      ...this.tuning(request),
    };
    const result = await this.provider.chatWithTools(resolved);
    this.logger.debug(
      `llm tool step: model=${result.model} type=${result.type} prompt=${result.usage.promptTokens ?? '?'} ` +
        `completion=${result.usage.completionTokens ?? '?'} finish=${result.finishReason ?? '?'}`,
    );
    return result;
  }

  private resolve(request: LlmRequest): ResolvedLlmRequest {
    if (!request.messages?.length) {
      throw new BadRequestException('LLM request needs at least one message');
    }
    return {
      system: request.system,
      messages: request.messages,
      ...this.tuning(request),
      json: request.json === true,
    };
  }

  /** Temperature, token cap and reasoning effort, with the defaults applied and checked. */
  private tuning(
    request: Pick<LlmRequest, 'temperature' | 'maxTokens' | 'reasoning'>,
  ): Pick<ResolvedLlmRequest, 'temperature' | 'maxTokens' | 'reasoning'> {
    const temperature = request.temperature ?? DEFAULT_LLM_TEMPERATURE;
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
      throw new BadRequestException('LLM temperature must be between 0 and 2');
    }
    const asked = request.maxTokens ?? this.maxOutputTokens;
    if (!Number.isInteger(asked) || asked < 1) {
      throw new BadRequestException('LLM maxTokens must be a positive whole number');
    }
    const reasoning = request.reasoning ?? this.reasoningEffort;
    if (!(LLM_REASONING_EFFORTS as readonly string[]).includes(reasoning)) {
      throw new BadRequestException(
        `LLM reasoning must be one of: ${LLM_REASONING_EFFORTS.join(', ')}`,
      );
    }
    return {
      temperature,
      // Callers may ask for less than the configured cap, never more.
      maxTokens: Math.min(asked, this.maxOutputTokens),
      reasoning,
    };
  }
}
