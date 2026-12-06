import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** Without the TELEGRAM_* settings the bot is off: only status answers, with enabled: false. */
describe('Telegram bot turned off (e2e)', () => {
  let t: TestApp;
  let auth: string;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
    const user = await t.app.get(UsersService).create('off@example.com', 'not-a-hash');
    auth = `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('status says the bot is off', async () => {
    const res = await http().get('/telegram/status').set('Authorization', auth).expect(200);
    expect(res.body).toEqual({ enabled: false, linked: false, botUsername: null });
  });

  it('every other route answers 404 and nothing is sent', async () => {
    await http().post('/telegram/link-token').set('Authorization', auth).expect(404);
    await http().delete('/telegram/link').set('Authorization', auth).expect(404);
    await http()
      .post('/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', 'anything_at_all_0123')
      .send({ update_id: 1, message: { chat: { id: 1, type: 'private' }, text: '/help' } })
      .expect(404);

    const trip = await http()
      .post('/trips')
      .set('Authorization', auth)
      .send({
        destinationCity: 'Rome',
        destinationCountry: 'Italy',
        hotelName: 'Test Hotel',
        lat: FAKE_CENTER.lat,
        lng: FAKE_CENTER.lng,
        startDate: '2026-12-01',
        endDate: '2026-12-02',
        purposes: ['culture'],
        interests: ['museums'],
      })
      .expect(201);
    await http()
      .post(`/trips/${trip.body._id}/schedule/send`)
      .set('Authorization', auth)
      .expect(404);
    expect(t.telegram.calls).toEqual([]);
  });
});
