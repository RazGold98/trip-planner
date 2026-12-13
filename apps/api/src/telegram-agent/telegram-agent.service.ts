import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { tripTimeZone } from '../common/time-zone';
import { LLM_QUOTA_REACHED_MESSAGE } from '../llm/llm-quota.service';
import { LlmService } from '../llm/llm.service';
import type { LlmChatMessage, LlmToolRequest, LlmToolResult } from '../llm/llm.types';
import { readTelegramConfig } from '../telegram/telegram.config';
import { dateInZone } from '../telegram/telegram-dates';
import { AGENT_GOOGLE_SOURCE, TEXTS } from '../telegram/telegram-texts';
import type { AgentTrip } from './agent-data';
import { AgentMemoryStore, mergePlaceIds } from './agent-memory';
import { buildSystemPrompt, timeInZone } from './agent-prompt';
import {
  AgentTools,
  TOOL_DEFINITIONS,
  PROPOSE_TOOLS,
  type ToolContext,
  type ToolResult,
  type ToolRun,
  toolResultText,
} from './agent-tools';
import { stripUnknownUrls } from './maps-link';
import { ProposalStore } from './proposals';
import {
  AgentUsageStore,
  BOT_QUOTA_REACHED_MESSAGE,
  LlmBotQuotaService,
  USER_DAILY_MESSAGES,
} from './agent-usage';

/** LLM calls per question at most; the last one must answer in text. */
export const MAX_ITERATIONS = 4;
/** Tool calls per question at most (each may reach Google: see the report on cost). */
export const MAX_TOOL_CALLS = 6;
/** Longest question accepted (characters). */
export const MAX_QUESTION_LENGTH = 500;
/** Longest answer sent (characters; Telegram allows 4096). */
export const MAX_ANSWER_LENGTH = 3500;

export type AgentOutcome =
  'answered' | 'proposal' | 'fallback' | 'too_long' | 'user_limit' | 'bot_limit';

export type AgentReply = {
  /** Plain text (the caller escapes it for Telegram HTML). */
  text: string;
  outcome: AgentOutcome;
  llmCalls: number;
  tools: ToolRun[];
  /** outcome 'proposal': the text is the code-built preview; the bot adds the buttons. */
  proposalId?: string;
  /** Preview messages of proposals the new one replaced: the bot removes their buttons. */
  supersededMessageIds?: number[];
};

export type AgentQuestion = {
  chatId: number;
  userId: string;
  /** The selected trip (from the linked chat; ownership is checked again by every tool). */
  trip: AgentTrip;
  text: string;
};

/**
 * The Telegram AI agent (read-only): answers a free-text question about the selected trip
 * with up to MAX_ITERATIONS LLM calls and the read-only tools. Never throws: every
 * failure becomes a short Hebrew answer. Logs counts and names only, never the text.
 */
@Injectable()
export class TelegramAgentService {
  private readonly logger = new Logger('TelegramAgent');
  private readonly timeZone: string;
  /** Tests set the clock. */
  now: () => Date = () => new Date();

  constructor(
    config: ConfigService,
    private readonly llm: LlmService,
    private readonly tools: AgentTools,
    private readonly memory: AgentMemoryStore,
    private readonly usage: AgentUsageStore,
    private readonly botQuota: LlmBotQuotaService,
    private readonly proposals: ProposalStore,
  ) {
    this.timeZone = readTelegramConfig(config).timezone;
  }

  /** Forgets the conversation (trip switched, chat unlinked). */
  /**
   * Forgets the conversation and cancels its pending proposal. Returns the preview
   * messages whose buttons should be removed.
   */
  async reset(chatId: number): Promise<number[]> {
    const cancelled = await this.proposals.cancelPending(chatId);
    await this.memory.reset(chatId);
    return cancelled.flatMap((p) => (p.messageId !== undefined ? [p.messageId] : []));
  }

  async answer(question: AgentQuestion): Promise<AgentReply> {
    const runs: ToolRun[] = [];
    let llmCalls = 0;
    const reply = (text: string, outcome: AgentOutcome, proposalId?: string): AgentReply => {
      this.logger.log(
        `agent ${outcome}: llm=${llmCalls} tools=${runs.map((r) => r.name).join(',') || '-'}`,
      );
      return { text, outcome, llmCalls, tools: runs, ...(proposalId ? { proposalId } : {}) };
    };

    const text = question.text.trim();
    if (Array.from(text).length > MAX_QUESTION_LENGTH) return reply(TEXTS.agentTooLong, 'too_long');

    try {
      const now = this.now();
      // The per-user count keeps its day in TELEGRAM_DEFAULT_TIMEZONE.
      const quotaDay = dateInZone(now, this.timeZone);
      if (!(await this.usage.consume(question.userId, quotaDay, USER_DAILY_MESSAGES))) {
        return reply(TEXTS.agentUserLimit, 'user_limit');
      }

      const { chatId, userId, trip } = question;
      // "Now" for the agent: the trip's own zone (old trips: the default zone).
      const zone = tripTimeZone({ destinationTimeZone: trip.timeZone }, this.timeZone);
      const day = dateInZone(now, zone);
      const memory = await this.memory.load(chatId, userId, trip.id);
      const system = buildSystemPrompt(
        trip,
        { date: day, time: timeInZone(now, zone), timeZone: zone },
        this.tools.rememberedPlaces(trip, memory.placeIds),
      );
      const messages: LlmChatMessage[] = [
        ...memory.messages.map((m) => ({ role: m.role, content: m.text }) as LlmChatMessage),
        { role: 'user', content: text },
      ];
      const context: ToolContext = {
        chatId,
        userId,
        tripId: trip.id,
        knownIds: new Set(memory.placeIds),
      };
      /** Ids of this question's tool results, newest first, for the memory. */
      const turnIds = () =>
        [...runs].reverse().flatMap((run) => (run.result.ok ? (run.result.placeIds ?? []) : []));
      let placeData = false;
      /** The links tools returned in this question: the only ones the answer may keep. */
      const urls = new Set<string>();

      for (let i = 0; i < MAX_ITERATIONS; i += 1) {
        const last = i === MAX_ITERATIONS - 1;
        let result: LlmToolResult;
        try {
          // The bot's own daily cap, then the app-wide one (inside the provider).
          this.botQuota.consume();
          llmCalls += 1;
          result = await this.llm.chatWithTools(request(system, messages, last));
        } catch (err) {
          if (isQuotaError(err)) return reply(TEXTS.agentDailyLimit, 'bot_limit');
          this.logger.warn(`agent llm call failed (${(err as Error)?.name ?? 'Error'})`);
          return reply(TEXTS.agentFallback, 'fallback');
        }

        if (result.type === 'text') {
          // Links the model wrote itself are removed: only tool links stay.
          const checked = stripUnknownUrls(result.text, urls);
          if (checked.removed > 0) {
            this.logger.warn(`agent answer: removed ${checked.removed} link(s) not from a tool`);
          }
          const answer = finalText(checked.text, placeData);
          if (!answer) return reply(TEXTS.agentFallback, 'fallback');
          await this.memory.append(
            chatId,
            userId,
            trip.id,
            [
              { role: 'user', text },
              { role: 'assistant', text: answer },
            ],
            mergePlaceIds(turnIds(), memory.placeIds),
          );
          return reply(answer, 'answered');
        }
        // The last call may not use tools: asking again means no answer.
        if (last) break;

        messages.push({ role: 'assistant', content: result.text ?? null, toolCalls: result.calls });
        for (const call of result.calls) {
          // After a proposal, other calls of the same batch are not run (one per question).
          if (context.proposalId && !PROPOSE_TOOLS.has(call.name)) continue;
          const outcome: ToolResult =
            runs.length >= MAX_TOOL_CALLS
              ? {
                  ok: false,
                  error: 'too_many_tool_calls',
                  message: 'Too many tool calls for one question. Answer with what you have.',
                }
              : await this.tools.run(call, context);
          runs.push({ name: call.name, arguments: call.arguments, result: outcome });
          if (outcome.ok && outcome.placeData) placeData = true;
          if (outcome.ok) {
            for (const url of outcome.urls ?? []) urls.add(url);
            for (const id of outcome.placeIds ?? []) context.knownIds.add(id);
          }
          messages.push({ role: 'tool', toolCallId: call.id, content: toolResultText(outcome) });
        }
        // A proposal ends the question: the preview (built by code) goes to the user with
        // the buttons. The model writes nothing about it, so it cannot claim it is done.
        const proposed = runs.find((run) => run.result.ok && run.result.proposal);
        if (proposed?.result.ok && proposed.result.proposal) {
          const { proposalId, preview } = proposed.result.proposal;
          await this.memory.append(
            chatId,
            userId,
            trip.id,
            [
              { role: 'user', text },
              { role: 'assistant', text: preview },
            ],
            mergePlaceIds(turnIds(), memory.placeIds),
          );
          const answer = reply(preview, 'proposal', proposalId);
          return context.supersededMessageIds?.length
            ? { ...answer, supersededMessageIds: context.supersededMessageIds }
            : answer;
        }
      }
      return reply(TEXTS.agentFallback, 'fallback');
    } catch (err) {
      // Mongo or anything unexpected: a calm answer, never a crash.
      this.logger.warn(`agent failed (${(err as Error)?.name ?? 'Error'})`);
      return reply(TEXTS.agentFallback, 'fallback');
    }
  }
}

function request(system: string, messages: LlmChatMessage[], last: boolean): LlmToolRequest {
  return {
    system,
    // A copy: the loop keeps adding to its own list.
    messages: [...messages],
    tools: TOOL_DEFINITIONS,
    toolChoice: last ? 'none' : 'auto',
  };
}

function isQuotaError(err: unknown): boolean {
  const message = (err as Error)?.message;
  return message === LLM_QUOTA_REACHED_MESSAGE || message === BOT_QUOTA_REACHED_MESSAGE;
}

/**
 * The model's answer as plain text (unknown links already removed): markdown marks removed, cut to MAX_ANSWER_LENGTH, and
 * the Google source line added when place data was used and the model left it out.
 * Empty when nothing is left.
 */
export function finalText(raw: string, placeData: boolean): string {
  let text = raw
    .replace(/```[a-z]*\n?/gi, '')
    // Bold marks, but never inside a link (a place id may hold "__").
    .replace(/(\b(?:https?:\/\/|www\.)[^\s<>"'`]+)|\*\*|__/gi, (match, url?: string) => url ?? '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '';
  const chars = Array.from(text);
  if (chars.length > MAX_ANSWER_LENGTH) text = `${chars.slice(0, MAX_ANSWER_LENGTH - 1).join('')}…`;
  if (placeData && !text.includes('Google Maps')) text = `${text}\n\n${AGENT_GOOGLE_SOURCE}`;
  return text;
}
