import request from 'supertest';
import { REGISTRATION_CLOSED_MESSAGE } from '../src/auth/auth.controller';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * Registration closed (ALLOW_REGISTRATION=false): register is 403, login still works
 * for users who already exist. Also checks the security headers and CORS defaults.
 */
describe('Auth hardening (e2e): registration closed, headers, CORS', () => {
  let t: TestApp;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp({ ALLOW_REGISTRATION: 'false' });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('answers 403 with a clear message on POST /auth/register', async () => {
    const res = await http()
      .post('/auth/register')
      .send({ email: 'new@example.com', password: 'correct-horse-battery' })
      .expect(403);
    expect(res.body).toEqual({
      statusCode: 403,
      message: REGISTRATION_CLOSED_MESSAGE,
      error: 'Forbidden',
    });
  });

  it('still lets an existing user log in', async () => {
    // Create the user directly: registration is closed.
    const { UsersService } = await import('../src/users/users.service.js');
    const { hash } = await import('bcryptjs');
    await t.app
      .get(UsersService)
      .create('existing@example.com', await hash('correct-horse-battery', 4));

    const res = await http()
      .post('/auth/login')
      .send({ email: 'existing@example.com', password: 'correct-horse-battery' })
      .expect(200);
    expect(typeof res.body.accessToken).toBe('string');
  });

  it('keeps the uniform 401 message for a wrong password', async () => {
    const res = await http()
      .post('/auth/login')
      .send({ email: 'existing@example.com', password: 'wrong-password-123' })
      .expect(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it('sends helmet security headers and no X-Powered-By', async () => {
    const res = await http().get('/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
    expect(res.headers).not.toHaveProperty('x-powered-by');
    expect(res.headers).not.toHaveProperty('content-security-policy');
  });

  it('sends no CORS headers when CORS_ORIGINS is not set', async () => {
    const res = await http().get('/health').set('Origin', 'https://evil.example').expect(200);
    expect(res.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('never returns a stack trace in an error response', async () => {
    const res = await http().get('/trips/not-an-id').expect(401);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|at .*\(.*\.ts:\d+/);
  });
});
