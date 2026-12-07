export type LlmRole = 'user' | 'assistant';

/**
 * OpenRouter `reasoning.effort` values we allow. 'none' turns thinking off, but models
 * that require reasoning (e.g. some Gemini 3 models) reject it; 'minimal' is the lowest
 * level those accept.
 */
export const LLM_REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high'] as const;
export type LlmReasoningEffort = (typeof LLM_REASONING_EFFORTS)[number];

export type LlmMessage = { role: LlmRole; content: string };

/** What callers send to LlmService.complete(). */
export type LlmRequest = {
  /** Instructions for the model; sent as the first (system) message. */
  system: string;
  /** The conversation after the system prompt, oldest first. At least one message. */
  messages: LlmMessage[];
  /** 0 to 2. Default 0.2 (low: steady, repeatable answers). */
  temperature?: number;
  /** Cap on the answer length. Default and upper bound: LLM_MAX_OUTPUT_TOKENS. */
  maxTokens?: number;
  /** Ask the model for one JSON object (response_format json_object where the model supports it). */
  json?: boolean;
  /** How much the model may think before answering. Default: LLM_REASONING_EFFORT (low). */
  reasoning?: LlmReasoningEffort;
};

/** The request after LlmService has applied the defaults; what providers receive. */
export type ResolvedLlmRequest = Required<Omit<LlmRequest, 'json'>> & { json: boolean };

export type LlmUsage = {
  promptTokens?: number;
  /** Includes the reasoning tokens. */
  completionTokens?: number;
  /** Thinking tokens (part of completionTokens), when the provider reports them. */
  reasoningTokens?: number;
};

export type LlmResult = {
  text: string;
  /** The model that answered (OpenRouter may report a more exact id than the one asked for). */
  model: string;
  usage: LlmUsage;
  /** e.g. 'stop', 'length'; undefined when the provider did not say. */
  finishReason?: string;
};

/** A tool the model may call (OpenAI-compatible function tool). `parameters` is a JSON schema. */
export type LlmToolDefinition = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

/** One tool call from the model. `arguments` is the raw JSON text: callers must parse and check it. */
export type LlmToolCall = { id: string; name: string; arguments: string };

/** A message of a tool-using conversation (after the system prompt). */
export type LlmChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; content: string };

/** What callers send to LlmService.chatWithTools(). */
export type LlmToolRequest = {
  system: string;
  /** Oldest first. At least one message. */
  messages: LlmChatMessage[];
  tools: LlmToolDefinition[];
  /** 'none' forces a text answer (the tools stay listed). Default 'auto'. */
  toolChoice?: 'auto' | 'none';
  temperature?: number;
  maxTokens?: number;
  reasoning?: LlmReasoningEffort;
};

/** The tool request after LlmService has applied the defaults. */
export type ResolvedLlmToolRequest = Required<LlmToolRequest>;

/** A text answer, or the tools the model wants to call (with any text it sent along). */
export type LlmToolResult = (
  { type: 'text'; text: string } | { type: 'tool_calls'; calls: LlmToolCall[]; text?: string }
) & { model: string; usage: LlmUsage; finishReason?: string };
