import request from 'supertest';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * Rate limiting on the auth routes. The limit is lowered to 3 per minute here so the
 * test needs only a few requests (production default: 10).
 */
describe('Auth rate limit (e2e)', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());
  const LIMIT = 3;

  beforeAll(async () => {
    t = await createTestApp({
      AUTH_RATE_LIMIT_PER_MINUTE: String(LIMIT),
      CORS_ORIGINS: 'https://app.example.com',
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('answers 429 on /auth/login after the limit, with the normal 401 before it', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      const res = await http()
        .post('/auth/login')
        .send({ email: 'nobody@example.com', password: 'wrong-password-123' })
        .expect(401);
      expect(res.body.message).toBe('Invalid email or password');
    }
    const blocked = await http()
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'wrong-password-123' })
      .expect(429);
    expect(blocked.body.message).toBe('Too many attempts, try again in a minute');
    // Named throttler: the header is Retry-After-auth.
    expect(Object.keys(blocked.headers).some((h) => h.startsWith('retry-after'))).toBe(true);
  });

  it('limits /auth/register separately', async () => {
    for (let i = 0; i < LIMIT; i += 1) {
      await http()
        .post('/auth/register')
        .send({ email: `user${i}@example.com`, password: 'correct-horse-battery' })
        .expect(201);
    }
    await http()
      .post('/auth/register')
      .send({ email: 'one-more@example.com', password: 'correct-horse-battery' })
      .expect(429);
  });

  it('does not limit other routes', async () => {
    for (let i = 0; i < LIMIT + 2; i += 1) {
      await http().get('/health').expect(200);
    }
  });

  it('allows only the CORS_ORIGINS origins', async () => {
    const allowed = await http()
      .get('/health')
      .set('Origin', 'https://app.example.com')
      .expect(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('https://app.example.com');

    const other = await http().get('/health').set('Origin', 'https://evil.example').expect(200);
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });
});
