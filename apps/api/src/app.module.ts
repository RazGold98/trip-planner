import { Module, ValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { MongooseModule } from '@nestjs/mongoose';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { readAppConfig } from './config/app.config';
import { ROOT_ENV_PATH } from './config/env.path';
import { validateEnv } from './config/env.validation';
import { HealthModule } from './health/health.module';
import { LlmModule } from './llm/llm.module';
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
    // Rate limits are applied per route with ThrottlerGuard (only the auth routes today).
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [
          { name: 'auth', ttl: 60_000, limit: readAppConfig(config).authRateLimitPerMinute },
        ],
        errorMessage: 'Too many attempts, try again in a minute',
      }),
    }),
    HealthModule,
    UsersModule,
    AuthModule,
    TripsModule,
    // No endpoints yet: ready for the modules that will use LlmService.
    LlmModule,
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
