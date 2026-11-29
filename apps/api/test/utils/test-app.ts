import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { App } from 'supertest/types';

export const TEST_JWT_SECRET = 'test-jwt-secret-not-for-production';

export interface TestApp {
  app: INestApplication<App>;
  close: () => Promise<void>;
}

/**
 * Boots the full AppModule against an in-memory MongoDB, so tests never touch
 * the real Atlas database or the real secrets. Env vars are set *before*
 * AppModule is imported, because ConfigModule reads env at import time and
 * process.env values take precedence over the root .env file.
 */
export async function createTestApp(): Promise<TestApp> {
  const mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  // Tests never call Google, whatever the local .env says.
  process.env.PLACES_PROVIDER = 'fake';

  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  await app.init();

  return {
    app,
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}
