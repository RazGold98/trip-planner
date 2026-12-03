import { Logger, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

// Production logs: no debug/verbose (e.g. LLM token counts). Nothing logs request bodies.
const PRODUCTION_LOG_LEVELS: LogLevel[] = ['log', 'warn', 'error', 'fatal'];

async function bootstrap(): Promise<void> {
  const production = process.env.NODE_ENV === 'production';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: production ? PRODUCTION_LOG_LEVELS : undefined,
  });
  configureApp(app);
  app.enableShutdownHooks();

  // Render sets PORT; 0.0.0.0 so the platform's proxy can reach the server.
  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  Logger.log(`API listening on port ${port}`, 'Bootstrap');
}

void bootstrap();
