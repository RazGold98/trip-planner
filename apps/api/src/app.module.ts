import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { readAppConfig } from './config/app.config';
import { DESTINATION_IMAGES_RATE_LIMIT_PER_MINUTE } from './destinations/destination-images.config';
import { DestinationsModule } from './destinations/destinations.module';
import { ROOT_ENV_PATH } from './config/env.path';
import { validateEnv } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { LlmModule } from './llm/llm.module';
import { GENERATE_RATE_LIMIT_PER_MINUTE } from './schedule-generator/schedule-generator.service';
import { TelegramModule } from './telegram/telegram.module';
import { TripsModule } from './trips/trips.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ROOT_ENV_PATH,
      validate: validateEnv,
    }),
    MongooseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        uri: config.getOrThrow<string>('MONGODB_URI'),
        serverSelectionTimeoutMS: 5000,
      }),
    }),
    // Rate limits are applied per controller with a ThrottlerGuard. Each controller skips
    // the throttlers that are not its own (@SkipThrottle).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          { name: 'auth', ttl: 60_000, limit: readAppConfig(config).authRateLimitPerMinute },
          { name: 'destinations', ttl: 60_000, limit: DESTINATION_IMAGES_RATE_LIMIT_PER_MINUTE },
          // Place details and photos (expensive Google tiers): per user, on top of the daily caps.
          { name: 'details', ttl: 60_000, limit: 20 },
          { name: 'photos', ttl: 60_000, limit: 60 },
          // Schedule autosave and restoring saved places.
          { name: 'schedule', ttl: 60_000, limit: 60 },
          { name: 'resolve', ttl: 60_000, limit: 20 },
          // AI place descriptions: one LLM call per request, so a small per-user limit.
          { name: 'descriptions', ttl: 60_000, limit: 10 },
          // Telegram: link tokens and "send to Telegram", per user.
          { name: 'telegram', ttl: 60_000, limit: 5 },
          // The bot's webhook, per IP: generous (Telegram sends from a few addresses).
          { name: 'telegramWebhook', ttl: 60_000, limit: 600 },
          // The bank's search box (a Google request on a cache miss) and adding / removing.
          { name: 'placeSearch', ttl: 60_000, limit: 10 },
          { name: 'customPlaces', ttl: 60_000, limit: 30 },
          // "בנה לי לוז": 20 builds a minute per user.
          { name: 'generate', ttl: 60_000, limit: GENERATE_RATE_LIMIT_PER_MINUTE },
          // The trip form's destination search (typing, debounced): 40 a minute per user.
          { name: 'destinationSearch', ttl: 60_000, limit: 40 },
        ],
        errorMessage: 'Too many attempts, try again in a minute',
      }),
    }),
    HealthModule,
    UsersModule,
    AuthModule,
    TripsModule,
    DestinationsModule,
    // No endpoints yet: ready for the modules that will use LlmService.
    LlmModule,
    TelegramModule,
  ],
  providers: [
    // Global ValidationPipe, registered here (not in main.ts) so e2e tests get it too.
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
  ],
})
export class AppModule {}
