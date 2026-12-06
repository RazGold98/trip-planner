import { Injectable, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { TripsService } from '../trips/trips.service';
import type { TripDocument } from '../trips/trip.schema';
import { TelegramLinkService } from './telegram-link.service';
import { type SendMessageOptions, TelegramApiError, TelegramClient } from './telegram.client';
import {
  addDays,
  dateInZone,
  pickActiveTrip,
  shortDate,
  tripDateIso,
  tripDayIndex,
} from './telegram-dates';
import { parseDayCallback } from './telegram-format';
import {
  buttonAction,
  MAIN_KEYBOARD,
  outsideTripText,
  scheduleReadyText,
  TEXTS,
} from './telegram-texts';
import { type ParsedUpdate, parseCommand, parseUpdate } from './telegram-update';
import { TelegramService } from './telegram.service';

/** Update ids remembered to ignore Telegram's repeats. */
const SEEN_UPDATES_MAX = 500;
/** Messages and button presses per chat per minute; more are ignored. */
export const CHAT_RATE_LIMIT = 20;
const CHAT_RATE_WINDOW_MS = 60_000;
const CHATS_TRACKED_MAX = 5000;

/**
 * Handles webhook updates (no AI: links, fixed commands and day buttons). The controller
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
  /** Tests set the clock. */
  now: () => Date = () => new Date();

  constructor(
    private readonly client: TelegramClient,
    private readonly links: TelegramLinkService,
    private readonly telegram: TelegramService,
    private readonly trips: TripsService,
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
        this.logger.log('telegram link removed (stop)');
        return say(TEXTS.stopped, { removeKeyboard: true });
      case 'schedule':
        return this.sendFullSchedule(chatId, userId);
      case 'today':
      case 'tomorrow':
        return this.sendDayOf(chatId, userId, command);
      default:
        return say(TEXTS.unknown);
    }
  }

  private async userTrip(userId: string, offsetDays: number): Promise<TripDocument | null> {
    const trips = await this.trips.findAllForUser(userId);
    const date = addDays(dateInZone(this.now(), this.telegram.config.timezone), offsetDays);
    return pickActiveTrip(trips, date);
  }

  private async sendFullSchedule(chatId: number, userId: string): Promise<void> {
    const trip = await this.userTrip(userId, 0);
    if (!trip) {
      await this.client.sendMessage(chatId, TEXTS.noTrips);
      return;
    }
    const { dayCount, days } = await this.telegram.scheduleMessages(trip);
    await this.telegram.sendSeries(
      chatId,
      [scheduleReadyText(trip.destinationCity), ...days.flat(), TEXTS.pickDay],
      this.telegram.dayKeyboard(trip, dayCount),
    );
  }

  /** /today and /tomorrow, in TELEGRAM_DEFAULT_TIMEZONE. */
  private async sendDayOf(
    chatId: number,
    userId: string,
    which: 'today' | 'tomorrow',
  ): Promise<void> {
    const offset = which === 'today' ? 0 : 1;
    const trip = await this.userTrip(userId, offset);
    if (!trip) {
      await this.client.sendMessage(chatId, TEXTS.noTrips);
      return;
    }
    const date = addDays(dateInZone(this.now(), this.telegram.config.timezone), offset);
    const index = tripDayIndex(trip, date);
    const messages = index === null ? null : await this.telegram.oneDay(trip, index);
    if (!messages) {
      await this.client.sendMessage(
        chatId,
        outsideTripText(
          which,
          shortDate(date),
          trip.destinationCity,
          shortDate(tripDateIso(trip.startDate)),
          shortDate(tripDateIso(trip.endDate)),
        ),
      );
      return;
    }
    await this.telegram.sendSeries(chatId, messages);
  }

  /** A day button: only for the trip's owner (the user linked to this chat). */
  private async handleCallback(update: Extract<ParsedUpdate, { type: 'callback' }>): Promise<void> {
    const target = parseDayCallback(update.data);
    const userId = await this.links.userFor(update.chatId);
    const trip =
      target && userId && Types.ObjectId.isValid(target.tripId)
        ? await this.trips.findOneForUser(userId, target.tripId).catch(() => null)
        : null;
    const messages = trip && target ? await this.telegram.oneDay(trip, target.dayIndex) : null;
    if (!trip || !messages) {
      await this.client.answerCallbackQuery(
        update.callbackId,
        userId ? TEXTS.tripGone : TEXTS.notLinked,
      );
      return;
    }
    await this.client.answerCallbackQuery(update.callbackId);

    const keyboard = this.telegram.dayKeyboard(trip, await this.telegram.dayCount(trip));
    if (messages.length === 1) {
      try {
        await this.client.editMessageText(update.chatId, update.messageId, messages[0], {
          keyboard,
        });
        return;
      } catch (err) {
        if (!(err instanceof TelegramApiError) || err.kind !== 'rejected') throw err;
        // Same day pressed again: nothing to change. Too old to edit: send it instead.
        if (err.description.toLowerCase().includes('not modified')) return;
      }
    }
    await this.telegram.sendSeries(update.chatId, messages, keyboard);
  }
}
