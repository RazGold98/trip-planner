import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { ScheduleModule } from '../schedule/schedule.module';
import { TelegramAgentModule } from '../telegram-agent/telegram-agent.module';
import { TripsModule } from '../trips/trips.module';
import { TelegramBotService } from './telegram-bot.service';
import {
  TelegramLink,
  TelegramLinkSchema,
  TelegramLinkToken,
  TelegramLinkTokenSchema,
} from './telegram-link.schema';
import { TelegramLinkService } from './telegram-link.service';
import { DisabledTelegramClient, HttpTelegramClient, TelegramClient } from './telegram.client';
import { readTelegramConfig } from './telegram.config';
import { ScheduleSendController, TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

/**
 * The Telegram bot "יוני מדריך הטיולים": account linking, the webhook, sending the schedule
 * and free-text questions (TelegramAgentModule).
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TelegramLink.name, schema: TelegramLinkSchema },
      { name: TelegramLinkToken.name, schema: TelegramLinkTokenSchema },
    ]),
    TripsModule,
    ScheduleModule,
    TelegramAgentModule,
  ],
  controllers: [TelegramController, ScheduleSendController],
  providers: [
    TelegramLinkService,
    TelegramService,
    TelegramBotService,
    {
      provide: TelegramClient,
      inject: [ConfigService],
      useFactory: (config: ConfigService): TelegramClient => {
        const settings = readTelegramConfig(config);
        return settings.enabled
          ? new HttpTelegramClient(settings.token)
          : new DisabledTelegramClient();
      },
    },
  ],
})
export class TelegramModule {}
