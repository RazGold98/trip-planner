import { Injectable, Logger } from '@nestjs/common';
import { tripTimeZone } from '../common/time-zone';
import { toAgentTrip } from '../telegram-agent/agent-data';
import { sanitizeMemoryText } from '../telegram-agent/agent-memory';
import { ProposalService } from '../telegram-agent/proposal.service';
import { parseProposalCallback, proposalCallbackData } from '../telegram-agent/proposals';
import {
  type AgentReply,
  MAX_QUESTION_LENGTH,
  TelegramAgentService,
} from '../telegram-agent/telegram-agent.service';
import { TripsService } from '../trips/trips.service';
import type { TripDocument } from '../trips/trip.schema';
import { TelegramLinkService } from './telegram-link.service';
import {
  type InlineKeyboard,
  type SendMessageOptions,
  TelegramApiError,
  TelegramClient,
} from './telegram.client';
import { addDays, dateInZone, shortDate, tripDayIndex } from './telegram-dates';
import { escapeHtml, parseDayCallback } from './telegram-format';
import {
  buttonAction,
  chosenTripText,
  MAIN_KEYBOARD,
  onlyTripText,
  PROPOSAL_TEXTS,
  outsideTripText,
  scheduleReadyText,
  TEXTS,
} from './telegram-texts';
import {
  MAX_TRIP_OPTIONS,
  orderTrips,
  parseTripCallback,
  selectTripForChat,
  tripCallbackData,
  tripLabel,
  tripsSpanYears,
} from './telegram-trips';
import { type ParsedUpdate, parseCommand, parseUpdate } from './telegram-update';
import { TelegramService } from './telegram.service';

/** Update ids remembered to ignore Telegram's repeats. */
const SEEN_UPDATES_MAX = 500;
/** Messages and button presses per chat per minute; more are ignored. */
export const CHAT_RATE_LIMIT = 20;
const CHAT_RATE_WINDOW_MS = 60_000;
const CHATS_TRACKED_MAX = 5000;
/** A command waiting for "על איזה טיול מדובר?" runs only if the trip is chosen within this time. */
export const PENDING_TTL_MS = 10 * 60 * 1000;
/** Telegram shows "typing..." for about 5 seconds: sent again this often while the agent works. */
export const TYPING_REFRESH_MS = 4000;

type TripAction = 'today' | 'tomorrow' | 'schedule';
/** What waits for "על איזה טיול מדובר?": a button command, or a free-text question. */
type Pending = { action: TripAction } | { question: string };

/**
 * Handles webhook updates: links, the Hebrew buttons, day and trip buttons, and free text
 * (the AI agent, read-only). The controller
 * answers Telegram at once; the work runs here in the background, and a failure is only
 * logged (by event name, never the message text or a token).
 */
@Injectable()
export class TelegramBotService {
  private readonly logger = new Logger(TelegramBotService.name);
  private readonly seen = new Set<number>();
  private readonly seenOrder: number[] = [];
  private readonly chatHits = new Map<number, number[]>();
  private readonly running = new Set<Promise<void>>();
  /**
   * Per chat: the command or question that waits for a trip choice (the latest one wins;
   * memory only, PENDING_TTL_MS).
   */
  private readonly pending = new Map<number, Pending & { at: number }>();
  /** Tests set the clock. */
  now: () => Date = () => new Date();
  typingRefreshMs = TYPING_REFRESH_MS;

  constructor(
    private readonly client: TelegramClient,
    private readonly links: TelegramLinkService,
    private readonly telegram: TelegramService,
    private readonly trips: TripsService,
    private readonly agent: TelegramAgentService,
    private readonly proposals: ProposalService,
  ) {}

  /** Starts handling an authenticated update (never throws, never waits for the work). */
  accept(body: unknown): void {
    const update = parseUpdate(body);
    if (!update) return;
    if (this.seenBefore(update.updateId)) {
      this.logger.debug(`telegram update ignored (duplicate ${update.updateId})`);
      return;
    }
    if (update.type === 'ignored') return;
    if (update.chatType !== 'private') return;
    if (!this.allowChat(update.chatId)) return;

    const task = this.handle(update)
      .catch((err: unknown) => {
        const kind = err instanceof TelegramApiError ? err.kind : ((err as Error)?.name ?? 'Error');
        this.logger.warn(`telegram update ${update.updateId} failed (${kind})`);
      })
      .finally(() => this.running.delete(task));
    this.running.add(task);
  }

  /** Resolves when every started update is done (tests). */
  async idle(): Promise<void> {
    while (this.running.size > 0) await Promise.all([...this.running]);
  }

  private seenBefore(updateId: number): boolean {
    if (this.seen.has(updateId)) return true;
    this.seen.add(updateId);
    this.seenOrder.push(updateId);
    while (this.seenOrder.length > SEEN_UPDATES_MAX) {
      this.seen.delete(this.seenOrder.shift() as number);
    }
    return false;
  }

  /** At most CHAT_RATE_LIMIT updates per chat per minute. */
  private allowChat(chatId: number): boolean {
    const now = this.now().getTime();
    const recent = (this.chatHits.get(chatId) ?? []).filter((t) => now - t < CHAT_RATE_WINDOW_MS);
    if (recent.length >= CHAT_RATE_LIMIT) {
      this.chatHits.set(chatId, recent);
      return false;
    }
    recent.push(now);
    this.chatHits.delete(chatId);
    this.chatHits.set(chatId, recent);
    while (this.chatHits.size > CHATS_TRACKED_MAX) {
      const oldest = this.chatHits.keys().next().value;
      if (oldest === undefined) break;
      this.chatHits.delete(oldest);
    }
    return true;
  }

  private async handle(update: Exclude<ParsedUpdate, { type: 'ignored' }>): Promise<void> {
    if (update.type === 'callback') return this.handleCallback(update);

    const chatId = update.chatId;
    const say = (html: string, options?: SendMessageOptions) =>
      this.client.sendMessage(chatId, html, options).then(() => undefined);
    // Linked chats get the Hebrew buttons with these answers (again on /start and help).
    const withButtons = { replyKeyboard: MAIN_KEYBOARD };
    const parsed = parseCommand(update.text);
    // A slash command, or a Hebrew button text ("היום", "כל הלוז"...) / "ניתוק".
    const command = parsed?.command ?? buttonAction(update.text);

    if (command === 'start') {
      const arg = parsed?.arg ?? '';
      if (arg) {
        const userId = await this.links.consumeToken(arg, chatId);
        this.logger.log(`telegram link ${userId ? 'created' : 'refused'}`);
        return userId ? say(TEXTS.welcome, withButtons) : say(TEXTS.linkExpired);
      }
      const linked = await this.links.userFor(chatId);
      return linked ? say(TEXTS.startLinked, withButtons) : say(TEXTS.startUnlinked);
    }

    const userId = await this.links.userFor(chatId);
    if (command === 'help') {
      return userId ? say(TEXTS.help, withButtons) : say(`${TEXTS.help}\n\n${TEXTS.notLinked}`);
    }
    if (!userId) return say(TEXTS.notLinked);

    switch (command) {
      case 'stop':
        await this.links.unlinkChat(chatId);
        this.pending.delete(chatId);
        await this.resetConversation(chatId);
        this.logger.log('telegram link removed (stop)');
        return say(TEXTS.stopped, { removeKeyboard: true });
      case 'schedule':
      case 'today':
      case 'tomorrow':
        return this.runForTrip(chatId, command);
      case 'switchTrip':
        return this.switchTrip(chatId);
      case 'newChat':
        // A fresh conversation: memory, waiting question and pending proposal go; the
        // link and the selected trip stay.
        this.pending.delete(chatId);
        await this.resetConversation(chatId);
        return say(TEXTS.newChat, withButtons);
      default:
        // An unknown slash command gets the short help; any other text is a question.
        if (parsed || !update.text.trim()) return say(TEXTS.unknown);
        return this.askAgent(chatId, update.text);
    }
  }

  /**
   * A free-text question for the AI agent, about the selected trip (several trips and no
   * valid choice: the trip question first). "typing..." is shown while it works.
   */
  private async askAgent(chatId: number, text: string): Promise<void> {
    // A new question replaces anything that waited for a trip choice.
    this.pending.delete(chatId);
    if (Array.from(text.trim()).length > MAX_QUESTION_LENGTH) {
      await this.client.sendMessage(chatId, TEXTS.agentTooLong);
      return;
    }
    const context = await this.chatTrips(chatId);
    if (!context) {
      await this.client.sendMessage(chatId, TEXTS.notLinked);
      return;
    }
    const { selection, withYear } = context;
    if (selection.kind === 'none') {
      await this.client.sendMessage(chatId, TEXTS.noTrips);
      return;
    }
    if (selection.kind === 'choose') {
      // Answered once the user picks a trip (user text only, within PENDING_TTL_MS).
      const question = sanitizeMemoryText(text).slice(0, MAX_QUESTION_LENGTH);
      if (question) this.rememberPending(chatId, { question });
      await this.sendTripChoice(chatId, selection.options, withYear);
      return;
    }
    await this.runAgent(chatId, context.userId, selection.trip, text);
  }

  /** The agent's answer about `trip`, with "typing..." while it works. */
  private async runAgent(
    chatId: number,
    userId: string,
    trip: TripDocument,
    text: string,
  ): Promise<void> {
    const typing = () => {
      this.client.sendChatAction(chatId, 'typing').catch(() => undefined);
    };
    typing();
    const timer = setInterval(typing, this.typingRefreshMs);
    let reply: AgentReply;
    try {
      reply = await this.agent.answer({ chatId, userId, trip: toAgentTrip(trip), text });
    } finally {
      clearInterval(timer);
    }
    // A proposal: the code-built preview with "אשר ✓" / "בטל".
    const keyboard = reply.proposalId
      ? [
          [
            {
              text: PROPOSAL_TEXTS.approve,
              callback_data: proposalCallbackData('ok', reply.proposalId),
            },
            {
              text: PROPOSAL_TEXTS.cancel,
              callback_data: proposalCallbackData('no', reply.proposalId),
            },
          ],
        ]
      : undefined;
    const sent = await this.client.sendMessage(
      chatId,
      escapeHtml(reply.text),
      keyboard ? { keyboard } : {},
    );
    if (reply.proposalId) await this.proposals.attachMessage(reply.proposalId, sent.message_id);
    // The proposal this one replaced can no longer be approved: take its buttons away.
    await this.removeButtons(chatId, reply.supersededMessageIds ?? []);
  }

  /** Forgets the conversation; the buttons of a cancelled proposal are removed. */
  private async resetConversation(chatId: number): Promise<void> {
    await this.removeButtons(chatId, await this.agent.reset(chatId));
  }

  /**
   * Removes the inline buttons of these messages. Telegram may refuse (message too old,
   * already edited): logged, never a failure; a later tap is answered as not valid.
   */
  private async removeButtons(chatId: number, messageIds: readonly number[]): Promise<void> {
    for (const messageId of messageIds) {
      try {
        await this.client.removeInlineKeyboard(chatId, messageId);
      } catch (err) {
        const kind = err instanceof TelegramApiError ? err.kind : ((err as Error)?.name ?? 'Error');
        this.logger.warn(`telegram proposal buttons not removed (${kind})`);
      }
    }
  }

  /** The chat's trips and which one the bot talks about (null when not linked any more). */
  private async chatTrips(chatId: number) {
    const link = await this.links.linkOf(chatId);
    if (!link) return null;
    const trips = await this.trips.findAllForUser(link.userId);
    const today = dateInZone(this.now(), this.telegram.config.timezone);
    return {
      userId: link.userId,
      trips,
      withYear: tripsSpanYears(trips),
      selection: selectTripForChat(trips, link.selectedTripId, today),
    };
  }

  /** "היום", "מחר", "כל הלוז": on the selected trip, or ask which trip first. */
  private async runForTrip(chatId: number, action: TripAction): Promise<void> {
    const context = await this.chatTrips(chatId);
    if (!context) {
      await this.client.sendMessage(chatId, TEXTS.notLinked);
      return;
    }
    const { selection, withYear } = context;
    if (selection.kind === 'none') {
      await this.client.sendMessage(chatId, TEXTS.noTrips);
      return;
    }
    if (selection.kind === 'choose') {
      this.rememberPending(chatId, { action });
      await this.sendTripChoice(chatId, selection.options, withYear);
      return;
    }
    await this.runAction(chatId, action, selection.trip, tripLabel(selection.trip, withYear));
  }

  private async runAction(
    chatId: number,
    action: TripAction,
    trip: TripDocument,
    label: string,
  ): Promise<void> {
    if (action === 'schedule') return this.sendFullSchedule(chatId, trip, label);
    return this.sendDayOf(chatId, action, trip, label);
  }

  /** "החלף טיול": the choice again (one trip: says so). */
  private async switchTrip(chatId: number): Promise<void> {
    const context = await this.chatTrips(chatId);
    if (!context) {
      await this.client.sendMessage(chatId, TEXTS.notLinked);
      return;
    }
    const { trips, withYear } = context;
    this.pending.delete(chatId);
    // Another trip may come next: the conversation starts over.
    await this.resetConversation(chatId);
    if (trips.length === 0) {
      await this.client.sendMessage(chatId, TEXTS.noTrips);
      return;
    }
    if (trips.length === 1) {
      await this.client.sendMessage(chatId, onlyTripText(tripLabel(trips[0], withYear)));
      return;
    }
    const today = dateInZone(this.now(), this.telegram.config.timezone);
    await this.sendTripChoice(
      chatId,
      orderTrips(trips, today).slice(0, MAX_TRIP_OPTIONS),
      withYear,
    );
  }

  /** "על איזה טיול מדובר?" with one button per trip. */
  private async sendTripChoice(
    chatId: number,
    options: readonly TripDocument[],
    withYear: boolean,
  ): Promise<void> {
    await this.client.sendMessage(chatId, TEXTS.chooseTrip, {
      keyboard: options.map((trip) => [
        { text: tripLabel(trip, withYear), callback_data: tripCallbackData(String(trip._id)) },
      ]),
    });
  }

  /** The command or question waiting for a trip choice (10 minutes, in memory). */
  private rememberPending(chatId: number, entry: Pending): void {
    this.pending.delete(chatId);
    this.pending.set(chatId, { ...entry, at: this.now().getTime() });
    while (this.pending.size > CHATS_TRACKED_MAX) {
      const oldest = this.pending.keys().next().value;
      if (oldest === undefined) break;
      this.pending.delete(oldest);
    }
  }

  private takePending(chatId: number): Pending | null {
    const entry = this.pending.get(chatId);
    this.pending.delete(chatId);
    if (!entry || this.now().getTime() - entry.at > PENDING_TTL_MS) return null;
    return entry;
  }

  private async sendFullSchedule(chatId: number, trip: TripDocument, label: string): Promise<void> {
    const { dayCount, days } = await this.telegram.scheduleMessages(trip, label);
    await this.telegram.sendSeries(
      chatId,
      [scheduleReadyText(trip.destinationCity), ...days.flat(), TEXTS.pickDay],
      this.telegram.dayKeyboard(trip, dayCount),
    );
  }

  /**
   * "היום" and "מחר" on the selected trip: the date in the trip's own zone (old trips
   * without one: TELEGRAM_DEFAULT_TIMEZONE). The trip itself was chosen with the default.
   */
  private async sendDayOf(
    chatId: number,
    which: 'today' | 'tomorrow',
    trip: TripDocument,
    label: string,
  ): Promise<void> {
    const offset = which === 'today' ? 0 : 1;
    const zone = tripTimeZone(trip, this.telegram.config.timezone);
    const date = addDays(dateInZone(this.now(), zone), offset);
    const index = tripDayIndex(trip, date);
    const messages = index === null ? null : await this.telegram.oneDay(trip, index, label);
    if (!messages) {
      await this.client.sendMessage(chatId, outsideTripText(which, shortDate(date), label));
      return;
    }
    await this.telegram.sendSeries(chatId, messages);
  }

  /**
   * Button presses: a trip choice ("t:<id>") or a day ("d:<id>:<day>"). Both only for a
   * trip of the user linked to this chat; anything else gets a neutral answer.
   */
  private async handleCallback(update: Extract<ParsedUpdate, { type: 'callback' }>): Promise<void> {
    const proposal = parseProposalCallback(update.data);
    if (proposal) return this.answerProposal(update, proposal);
    const context = await this.chatTrips(update.chatId);
    if (!context) {
      await this.client.answerCallbackQuery(update.callbackId, TEXTS.notLinked);
      return;
    }
    // The user's own trips only (a trip of someone else is simply not in this list).
    const own = (tripId: string | undefined) =>
      tripId ? context.trips.find((trip) => String(trip._id) === tripId) : undefined;

    const choice = own(parseTripCallback(update.data) ?? undefined);
    if (choice) return this.chooseTrip(update, context.userId, choice, context.withYear);

    const target = parseDayCallback(update.data);
    const trip = own(target?.tripId);
    const label = trip ? tripLabel(trip, context.withYear) : '';
    const messages =
      trip && target ? await this.telegram.oneDay(trip, target.dayIndex, label) : null;
    if (!trip || !messages) {
      await this.client.answerCallbackQuery(update.callbackId, TEXTS.tripGone);
      return;
    }
    await this.client.answerCallbackQuery(update.callbackId);

    const keyboard = this.telegram.dayKeyboard(trip, await this.telegram.dayCount(trip));
    if (messages.length === 1) {
      const edited = await this.edit(update, messages[0], keyboard);
      if (edited) return;
    }
    await this.telegram.sendSeries(update.chatId, messages, keyboard);
  }

  /**
   * "אשר ✓" / "בטל" under a proposal (no LLM call). The proposal service checks that it
   * belongs to this chat and its linked user, applies it once, and refuses anything stale.
   * The buttons are removed in every case so they cannot be tapped again.
   */
  private async answerProposal(
    update: Extract<ParsedUpdate, { type: 'callback' }>,
    target: { answer: 'ok' | 'no'; proposalId: string },
  ): Promise<void> {
    await this.client.answerCallbackQuery(update.callbackId);
    const userId = await this.links.userFor(update.chatId);
    if (!userId) {
      await this.client.sendMessage(update.chatId, TEXTS.notLinked);
      return;
    }
    const result = await this.proposals.answer(
      update.chatId,
      userId,
      target.proposalId,
      target.answer,
    );
    await this.removeButtons(update.chatId, [update.messageId]);
    await this.client.sendMessage(update.chatId, escapeHtml(result.text));
  }

  /** A trip button: remember it, say so, then run the command that waited for it. */
  private async chooseTrip(
    update: Extract<ParsedUpdate, { type: 'callback' }>,
    userId: string,
    trip: TripDocument,
    withYear: boolean,
  ): Promise<void> {
    await this.client.answerCallbackQuery(update.callbackId);
    await this.links.selectTrip(userId, String(trip._id));
    await this.resetConversation(update.chatId);
    const label = tripLabel(trip, withYear);
    const text = chosenTripText(label);
    if (!(await this.edit(update, text))) await this.client.sendMessage(update.chatId, text);
    const waiting = this.takePending(update.chatId);
    if (!waiting) return;
    if ('action' in waiting) await this.runAction(update.chatId, waiting.action, trip, label);
    else await this.runAgent(update.chatId, userId, trip, waiting.question);
  }

  /**
   * Edits the pressed message. True when done (or nothing changed); false when Telegram
   * refused (e.g. too old to edit), so the caller sends a new message instead.
   */
  private async edit(
    update: Extract<ParsedUpdate, { type: 'callback' }>,
    html: string,
    keyboard?: InlineKeyboard,
  ): Promise<boolean> {
    try {
      await this.client.editMessageText(update.chatId, update.messageId, html, { keyboard });
      return true;
    } catch (err) {
      if (!(err instanceof TelegramApiError) || err.kind !== 'rejected') throw err;
      return err.description.toLowerCase().includes('not modified');
    }
  }
}
