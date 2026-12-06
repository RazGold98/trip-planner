import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OnlyThrottle } from '../common/guards/only-throttle';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { TripsService } from '../trips/trips.service';
import { TelegramBotService } from './telegram-bot.service';
import { TelegramLinkService } from './telegram-link.service';
import { tripLabel, tripsSpanYears } from './telegram-trips';
import { type SendResult, TelegramService } from './telegram.service';

/** Compares the webhook secret in constant time (both sides hashed to the same length first). */
export function secretMatches(given: unknown, expected: string): boolean {
  if (typeof given !== 'string' || given.length === 0 || expected.length === 0) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export type TelegramStatus = { enabled: boolean; linked: boolean; botUsername: string | null };

/**
 * Linking a website account to the Telegram bot, and the bot's webhook. With the bot off
 * (no TELEGRAM_* settings) every route but /status answers 404.
 */
@Controller('telegram')
export class TelegramController {
  constructor(
    private readonly telegram: TelegramService,
    private readonly links: TelegramLinkService,
    private readonly bot: TelegramBotService,
  ) {}

  private requireEnabled(): Extract<TelegramService['config'], { enabled: true }> {
    const config = this.telegram.config;
    if (!config.enabled) throw new NotFoundException();
    return config;
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  async status(@CurrentUser() user: AuthUser): Promise<TelegramStatus> {
    const config = this.telegram.config;
    if (!config.enabled) return { enabled: false, linked: false, botUsername: null };
    return {
      enabled: true,
      linked: (await this.links.chatFor(user.id)) !== null,
      botUsername: config.botUsername,
    };
  }

  /** A one-time t.me link (10 minutes) that links this account when opened in Telegram. */
  @Post('link-token')
  @UseGuards(JwtAuthGuard, UserThrottlerGuard)
  @OnlyThrottle('telegram')
  async linkToken(
    @CurrentUser() user: AuthUser,
  ): Promise<{ url: string; expiresInSeconds: number }> {
    const config = this.requireEnabled();
    const { token, expiresInSeconds } = await this.links.createToken(user.id);
    return { url: `https://t.me/${config.botUsername}?start=${token}`, expiresInSeconds };
  }

  @Delete('link')
  @UseGuards(JwtAuthGuard)
  async unlink(@CurrentUser() user: AuthUser): Promise<{ linked: false }> {
    this.requireEnabled();
    await this.links.unlinkUser(user.id);
    return { linked: false };
  }

  /**
   * Telegram's webhook. No JWT: the X-Telegram-Bot-Api-Secret-Token header must match
   * TELEGRAM_WEBHOOK_SECRET (403 with an empty body otherwise). The body is read leniently
   * (not a DTO, so Telegram's extra fields pass). Answers 200 at once; the work runs after.
   */
  @Post('webhook')
  @UseGuards(ThrottlerGuard)
  @OnlyThrottle('telegramWebhook')
  webhook(
    @Headers('x-telegram-bot-api-secret-token') secret: string | undefined,
    @Body() body: unknown,
    @Res() res: Response,
  ): void {
    const config = this.telegram.config;
    if (!config.enabled) {
      res.status(404).end();
      return;
    }
    if (!secretMatches(secret, config.webhookSecret)) {
      res.status(403).end();
      return;
    }
    this.bot.accept(body);
    res.status(200).end();
  }
}

/** "הטיול מוכן": sends the trip's schedule to the linked Telegram chat (owner only, 404 otherwise). */
@Controller('trips')
@UseGuards(JwtAuthGuard)
export class ScheduleSendController {
  constructor(
    private readonly telegram: TelegramService,
    private readonly trips: TripsService,
  ) {}

  @Post(':id/schedule/send')
  @HttpCode(200)
  @UseGuards(UserThrottlerGuard)
  @OnlyThrottle('telegram')
  async send(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<SendResult> {
    if (!this.telegram.enabled) throw new NotFoundException();
    const trip = await this.trips.findOneForUser(user.id, id);
    // The trip's label shows the year only when the user's trips span several years.
    const label = tripLabel(trip, tripsSpanYears(await this.trips.findAllForUser(user.id)));
    return this.telegram.sendSchedule(user.id, trip, label);
  }
}
