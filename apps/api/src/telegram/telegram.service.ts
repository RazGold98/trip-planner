import { ConflictException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ScheduleResolveService } from '../schedule/schedule-resolve.service';
import { isBlock, type ScheduleItemView, ScheduleService } from '../schedule/schedule.service';
import { LocationService } from '../trips/location.service';
import type { TripDocument } from '../trips/trip.schema';
import { TelegramLinkService } from './telegram-link.service';
import { TelegramApiError, TelegramClient, type InlineKeyboard } from './telegram.client';
import { readTelegramConfig, type TelegramConfig } from './telegram.config';
import { dayTitle, shortDate, tripDayDate } from './telegram-dates';
import {
  type BlockKind,
  type DayEntry,
  dayButtonText,
  dayCallbackData,
  formatDay,
} from './telegram-format';
import { scheduleReadyText, TEXTS } from './telegram-texts';

/** Google lookups (Place Details, minimal fields) at most per message set, on top of the daily cap. */
export const MAX_LOOKUPS_PER_SEND = 20;
/** Telegram allows at most 100 buttons in a keyboard. */
const MAX_DAY_BUTTONS = 100;
const BUTTONS_PER_ROW = 2;

export type SendResult = { sentDays: number; messages: number };

/** The error codes the web understands. */
export type SendErrorCode = 'NOT_LINKED' | 'EMPTY_SCHEDULE' | 'TELEGRAM_UNAVAILABLE';

function sendError(
  status: number,
  code: SendErrorCode,
  message: string,
  extra = {},
): HttpException {
  return new HttpException({ statusCode: status, code, message, ...extra }, status);
}

/**
 * Builds the schedule messages and sends them. Place names come from the server's
 * short memory; missing ones from the resolve service (same daily cap), only for the
 * places being sent. Nothing from Google is stored.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  readonly config: TelegramConfig;
  /** A short pause between messages of one series (Telegram asks for about 1 per second per chat). */
  pauseMs = 300;

  constructor(
    config: ConfigService,
    private readonly client: TelegramClient,
    private readonly links: TelegramLinkService,
    private readonly schedules: ScheduleService,
    private readonly resolver: ScheduleResolveService,
    private readonly locations: LocationService,
  ) {
    this.config = readTelegramConfig(config);
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  /** POST /trips/:id/schedule/send: the intro, then every day. */
  async sendSchedule(userId: string, trip: TripDocument, label: string): Promise<SendResult> {
    const chatId = await this.links.chatFor(userId);
    if (chatId === null) {
      throw new ConflictException({
        statusCode: 409,
        code: 'NOT_LINKED',
        message: 'Telegram is not linked',
      });
    }
    const schedule = await this.schedules.get(trip);
    if (schedule.items.length === 0) {
      throw new ConflictException({
        statusCode: 409,
        code: 'EMPTY_SCHEDULE',
        message: 'The schedule is empty',
      });
    }

    const days = await this.allDays(trip, schedule.days, schedule.items, label);
    const series = [
      { html: scheduleReadyText(trip.destinationCity) },
      ...days.flat().map((html) => ({ html })),
      { html: TEXTS.pickDay, keyboard: this.dayKeyboard(trip, schedule.days) },
    ];
    let sent = 0;
    try {
      for (const message of series) {
        await this.pause(sent);
        await this.client.sendMessage(chatId, message.html, { keyboard: message.keyboard });
        sent += 1;
      }
    } catch (err) {
      throw await this.sendFailure(err, chatId, sent);
    }
    // Sent from the trip's page: the user chose this trip, so the bot talks about it next.
    await this.links.selectTrip(userId, String(trip._id));
    this.logger.log(`telegram schedule sent (${sent} messages)`);
    return { sentDays: schedule.days, messages: sent };
  }

  /** A Telegram failure as a clear error; a chat that is gone is unlinked. */
  private async sendFailure(err: unknown, chatId: number, sent: number): Promise<HttpException> {
    if (!(err instanceof TelegramApiError)) throw err;
    const unlinked = err.kind === 'chat_gone';
    if (unlinked) await this.links.unlinkChat(chatId);
    this.logger.warn(`telegram send stopped (${err.kind})`);
    return sendError(
      HttpStatus.BAD_GATEWAY,
      'TELEGRAM_UNAVAILABLE',
      'Telegram did not accept the message',
      {
        reason: err.kind,
        unlinked,
        sentMessages: sent,
      },
    );
  }

  /** Sends one or more messages in order (the last one may carry a keyboard). */
  async sendSeries(
    chatId: number,
    messages: readonly string[],
    keyboard?: InlineKeyboard,
  ): Promise<void> {
    for (const [i, html] of messages.entries()) {
      await this.pause(i);
      await this.client.sendMessage(chatId, html, {
        keyboard: i === messages.length - 1 ? keyboard : undefined,
      });
    }
  }

  /** The trip's day count and the messages of every day (bot /schedule). */
  async scheduleMessages(
    trip: TripDocument,
    label: string,
  ): Promise<{ dayCount: number; days: string[][] }> {
    const schedule = await this.schedules.get(trip);
    return {
      dayCount: schedule.days,
      days: await this.allDays(trip, schedule.days, schedule.items, label),
    };
  }

  /** The messages of every day, in order. */
  async allDays(
    trip: TripDocument,
    dayCount: number,
    items: readonly ScheduleItemView[],
    label: string,
  ): Promise<string[][]> {
    const names = await this.placeNames(trip, items);
    return Array.from({ length: dayCount }, (_, day) =>
      this.formatTripDay(trip, day, items, names, label),
    );
  }

  /** The messages of one day, or null when the day is not in the trip. */
  async oneDay(trip: TripDocument, dayIndex: number, label: string): Promise<string[] | null> {
    const schedule = await this.schedules.get(trip);
    if (dayIndex < 0 || dayIndex >= schedule.days) return null;
    const dayItems = schedule.items.filter((item) => item.dayIndex === dayIndex);
    const names = await this.placeNames(trip, dayItems);
    return this.formatTripDay(trip, dayIndex, dayItems, names, label);
  }

  async dayCount(trip: TripDocument): Promise<number> {
    return (await this.schedules.get(trip)).days;
  }

  /** "יום 1 · 10.12" buttons, two per row. */
  dayKeyboard(trip: TripDocument, dayCount: number): InlineKeyboard {
    const tripId = String(trip._id);
    const buttons = Array.from({ length: Math.min(dayCount, MAX_DAY_BUTTONS) }, (_, day) => ({
      text: dayButtonText(day, shortDate(tripDayDate(trip, day))),
      callback_data: dayCallbackData(tripId, day),
    }));
    const rows: InlineKeyboard = [];
    for (let i = 0; i < buttons.length; i += BUTTONS_PER_ROW) {
      rows.push(buttons.slice(i, i + BUTTONS_PER_ROW));
    }
    return rows;
  }

  private formatTripDay(
    trip: TripDocument,
    dayIndex: number,
    items: readonly ScheduleItemView[],
    names: ReadonlyMap<string, string>,
    label: string,
  ): string[] {
    const entries = items
      .filter((item) => item.dayIndex === dayIndex)
      .sort((a, b) => a.order - b.order)
      .map((item): DayEntry => {
        const common = {
          ...(item.time ? { time: item.time } : {}),
          ...(item.note ? { note: item.note } : {}),
        };
        if (isBlock(item)) {
          return {
            kind: 'block',
            blockType: (item.blockType ?? 'CUSTOM') as BlockKind,
            title: item.title,
            ...common,
          };
        }
        const placeId = item.placeId ?? '';
        return { kind: 'place', placeId, name: names.get(placeId), ...common };
      });
    return formatDay(dayTitle(tripDayDate(trip, dayIndex)), entries, { tripLabel: label });
  }

  /**
   * Names for the places among `items`: from memory first; the rest through the resolve
   * service (at most MAX_LOOKUPS_PER_SEND, and its own daily cap). Never throws.
   */
  private async placeNames(
    trip: TripDocument,
    items: readonly ScheduleItemView[],
  ): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const missing: string[] = [];
    for (const item of items) {
      if (isBlock(item) || !item.placeId) continue;
      if (item.place?.name) names.set(item.placeId, item.place.name);
      else missing.push(item.placeId);
    }
    if (missing.length === 0) return names;

    try {
      const origin = await this.locations.getOrResolve(trip);
      if (!origin) return names;
      const results = await this.resolver.resolve(
        String(trip._id),
        origin,
        trip.interests,
        missing.slice(0, MAX_LOOKUPS_PER_SEND),
      );
      for (const result of results) {
        if ('place' in result) names.set(result.placeId, result.place.name);
      }
    } catch (err) {
      // A Google error never breaks the message: the name shows as unavailable.
      this.logger.warn(`telegram place names unavailable (${(err as Error)?.name ?? 'Error'})`);
    }
    return names;
  }

  private async pause(index: number): Promise<void> {
    if (index > 0 && this.pauseMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.pauseMs));
    }
  }
}
