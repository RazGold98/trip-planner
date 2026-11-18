import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { compare } from 'bcryptjs';
import { Connection } from 'mongoose';
import request from 'supertest';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/**
 * Requirements for auth. Several of these are EXPECTED TO FAIL until
 * AuthService.register() / login() are implemented.
 *
 * Contract:
 *  - POST /auth/register -> 201 { accessToken }
 *  - POST /auth/login    -> 200 { accessToken }
 *  - JWT payload         -> { sub: <user id>, email }
 *  - GET /me             -> 200 { id, email } with "Authorization: Bearer <token>"
 */
describe('Auth (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  const PASSWORD = 'correct-horse-battery';

  const http = () => request(t.app.getHttpServer());
  const register = (email: string, password = PASSWORD) =>
    http().post('/auth/register').send({ email, password });
  const login = (email: string, password = PASSWORD) =>
    http().post('/auth/login').send({ email, password });

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
  });

  afterEach(async () => {
    await connection.collection('users').deleteMany({});
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('POST /auth/register', () => {
    it('succeeds, returns a token, and stores only a bcrypt hash of the password', async () => {
      const res = await register('raz@example.com').expect(201);
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.accessToken.split('.')).toHaveLength(3);

      const stored = await connection.collection('users').findOne({ email: 'raz@example.com' });
      expect(stored).not.toBeNull();
      expect(stored).not.toHaveProperty('password');
      expect(stored!.passwordHash).not.toBe(PASSWORD);
      expect(stored!.passwordHash).toMatch(/^\$2[aby]\$\d{2}\$/);
      await expect(compare(PASSWORD, stored!.passwordHash)).resolves.toBe(true);
    });

    it('returns a token that works on GET /me', async () => {
      const res = await register('raz@example.com').expect(201);
      const me = await http()
        .get('/me')
        .set('Authorization', `Bearer ${res.body.accessToken}`)
        .expect(200);
      expect(me.body).toEqual({ id: expect.any(String), email: 'raz@example.com' });
    });

    it('rejects an existing email with 409, regardless of letter case', async () => {
      await register('raz@example.com').expect(201);
      await register('raz@example.com').expect(409);
      await register('RAZ@Example.COM').expect(409);
    });

    it.each([
      ['an invalid email', 'not-an-email', PASSWORD],
      ['a missing email', undefined, PASSWORD],
      ['a short password (7 chars)', 'raz@example.com', 'short77'],
      ['a missing password', 'raz@example.com', undefined],
    ])('rejects %s with 400', async (_label, email, password) => {
      await http().post('/auth/register').send({ email, password }).expect(400);
    });
  });

  describe('POST /auth/login', () => {
    it('succeeds with correct credentials and returns a token', async () => {
      await register('raz@example.com').expect(201);
      const res = await login('raz@example.com').expect(200);
      expect(typeof res.body.accessToken).toBe('string');
      expect(res.body.accessToken.split('.')).toHaveLength(3);
    });

    it('returns the SAME 401 error for a wrong password and for an unknown email', async () => {
      await register('raz@example.com').expect(201);

      const wrongPassword = await login('raz@example.com', 'wrong-password').expect(401);
      const unknownEmail = await login('nobody@example.com').expect(401);

      expect(wrongPassword.body.message).toBeDefined();
      expect(unknownEmail.body).toEqual(wrongPassword.body);
    });
  });

  describe('GET /me', () => {
    const createUserAndSign = async (expiresIn: number | '1h' = '1h') => {
      const user = await t.app
        .get(UsersService)
        .create('raz@example.com', 'not-a-real-hash-for-this-test');
      const token = await t.app
        .get(JwtService)
        .signAsync({ sub: user.id as string, email: user.email }, { expiresIn });
      return { user, token };
    };

    it('returns 401 without a token', async () => {
      await http().get('/me').expect(401);
    });

    it('returns 401 with a malformed token', async () => {
      await http().get('/me').set('Authorization', 'Bearer not.a.jwt').expect(401);
      await http().get('/me').set('Authorization', 'Bearer garbage').expect(401);
    });

    it('returns 401 with a token signed by a different secret', async () => {
      const { user } = await createUserAndSign();
      const forged = await t.app
        .get(JwtService)
        .signAsync({ sub: user.id as string, email: user.email }, { secret: 'attacker-secret' });
      await http().get('/me').set('Authorization', `Bearer ${forged}`).expect(401);
    });

    it('returns 401 with an expired token', async () => {
      const { token } = await createUserAndSign(-60);
      await http().get('/me').set('Authorization', `Bearer ${token}`).expect(401);
    });

    it('returns the user { id, email } with a valid token', async () => {
      const { user, token } = await createUserAndSign();
      const res = await http().get('/me').set('Authorization', `Bearer ${token}`).expect(200);
      expect(res.body).toEqual({ id: user.id, email: 'raz@example.com' });
    });
  });
});
