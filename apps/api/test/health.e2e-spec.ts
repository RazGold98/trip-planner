import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getConnectionToken } from '@nestjs/mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Connection } from 'mongoose';
import request from 'supertest';
import { App } from 'supertest/types';

/**
 * Runs against an in-memory MongoDB, so tests never touch the real
 * Atlas database. MONGODB_URI is set in process.env *before* AppModule is
 * imported (ConfigModule reads env at import time, and process.env values
 * take precedence over the .env file).
 */
describe('GET /health (e2e)', () => {
  let mongo: MongoMemoryServer;
  let app: INestApplication<App>;

  beforeAll(async () => {
    mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    const { AppModule } = await import('../src/app.module');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  it('returns status ok and db up when Mongo is connected', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });

  it('returns db down after the Mongo connection is closed', async () => {
    await app.get<Connection>(getConnectionToken()).close();
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'down' });
  });
});
