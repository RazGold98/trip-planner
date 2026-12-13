import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { FAKE_AGENT_TEXT } from '../src/llm/fake-llm.provider';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { PlaceLookupSource } from '../src/places/place-lookup.source';
import { TelegramBotService } from '../src/telegram/telegram-bot.service';
import { GOOGLE_SOURCE_LINE, UNKNOWN_PLACE_NAME } from '../src/telegram/telegram-format';
import {
  chosenTripText,
  MAIN_KEYBOARD,
  onlyTripText,
  outsideTripText,
  scheduleReadyText,
  TEXTS,
} from '../src/telegram/telegram-texts';
import { TelegramApiError } from '../src/telegram/telegram.client';
import { TelegramService } from '../src/telegram/telegram.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

const BOT_TOKEN = '123456789:AAFakeTokenForE2eTestsOnly_abcdefgh';
const SECRET = 'e2e_webhook_secret_0123456789';
/** /help in a chat that is not linked: the help, then how to connect (no buttons). */
/** The first line of every day message for the test trips (Rome, Dec 1-3). */
const TRIP_LINE_TEXT = 'טיול: Rome, Italy · 1–3.12';
const TRIP_LINE = `${TRIP_LINE_TEXT}\n`;
const UNLINKED_HELP = `${TEXTS.help}\n\n${TEXTS.notLinked}`;

/** The bot, linking and "send to Telegram" through the API (fake Telegram, fake places). */
describe('Telegram bot (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let bot: TelegramBotService;
  let users = 0;
  let nextChat = 1000;
  let nextUpdate = 1;
  /** Every response body and log line of the suite (checked for secrets at the end). */
  const seen: string[] = [];
  const linkTokens: string[] = [];

  const http = () => request(t.app.getHttpServer());
  const keep = <T extends { text: string }>(res: T): T => {
    seen.push(res.text ?? '');
    return res;
  };

  const newUser = async () => {
    users += 1;
    const user = await t.app.get(UsersService).create(`tg${users}@example.com`, 'not-a-hash');
    const id = user.id as string;
    return {
      id,
      auth: `Bearer ${await t.app.get(JwtService).signAsync({ sub: id, email: user.email })}`,
    };
  };
  /** A 3-day trip in Rome, Dec 1-3 2026. */
  const newTrip = async (
    auth: string,
    dates = { startDate: '2026-12-01', endDate: '2026-12-03' },
  ) => {
    const res = await http()
      .post('/trips')
      .set('Authorization', auth)
      .send({
        destinationCity: 'Rome',
        destinationCountry: 'Italy',
        hotelName: 'Test Hotel',
        lat: FAKE_CENTER.lat,
        lng: FAKE_CENTER.lng,
        ...dates,
        purposes: ['culture'],
        interests: ['museums', 'restaurants', 'coffee_and_cafes'],
      })
      .expect(201);
    return res.body._id as string;
  };
  const saveSchedule = (auth: string, tripId: string, items: object[]) =>
    http()
      .put(`/trips/${tripId}/schedule`)
      .set('Authorization', auth)
      .send({ version: 0, items })
      .expect(200);

  const webhook = async (body: unknown, secret: string | null = SECRET) => {
    const req = http().post('/telegram/webhook');
    if (secret !== null) req.set('X-Telegram-Bot-Api-Secret-Token', secret);
    const res = keep(await req.send(body as object));
    await bot.idle();
    return res;
  };
  const message = (
    chatId: number,
    text: string,
    chatType = 'private',
    updateId = nextUpdate++,
  ) => ({
    update_id: updateId,
    message: {
      message_id: updateId,
      from: { id: chatId, is_bot: false, first_name: 'Test' },
      chat: { id: chatId, type: chatType, first_name: 'Test' },
      date: 1765000000,
      text,
    },
  });
  const callback = (chatId: number, data: string, messageId = 55) => ({
    update_id: nextUpdate++,
    callback_query: {
      id: `cb${nextUpdate}`,
      from: { id: chatId, is_bot: false, first_name: 'Test' },
      chat_instance: 'x',
      data,
      message: { message_id: messageId, chat: { id: chatId, type: 'private' }, date: 1, text: 'x' },
    },
  });
  const linkToken = async (auth: string) => {
    const res = await http().post('/telegram/link-token').set('Authorization', auth).expect(201);
    const token = new URL(res.body.url).searchParams.get('start') as string;
    linkTokens.push(token);
    return { token, body: res.body };
  };
  /** Links a new private chat to the user, the way the website does it. */
  const link = async (auth: string, chatId = nextChat++) => {
    const { token } = await linkToken(auth);
    await webhook(message(chatId, `/start ${token}`));
    return chatId;
  };
  const status = async (auth: string) =>
    keep(await http().get('/telegram/status').set('Authorization', auth).expect(200)).body;
  const texts = (chatId: number) => t.telegram.sentTexts(chatId);

  beforeAll(async () => {
    t = await createTestApp({
      TELEGRAM_BOT_TOKEN: BOT_TOKEN,
      TELEGRAM_WEBHOOK_SECRET: SECRET,
      TELEGRAM_BOT_USERNAME: 'YoniTripGuideBot',
      TELEGRAM_DEFAULT_TIMEZONE: 'Asia/Jerusalem',
    });
    connection = t.app.get<Connection>(getConnectionToken());
    bot = t.app.get(TelegramBotService);
    // Midday on Dec 2 in Jerusalem: day 2 of the test trips.
    bot.now = () => new Date('2026-12-02T10:00:00Z');
    t.app.get(TelegramService).pauseMs = 0;
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        seen.push(
          args.map((a) => (a instanceof Error ? `${a.message} ${a.stack}` : String(a))).join(' '),
        );
      });
    }
  });

  beforeEach(() => t.telegram.reset());

  afterAll(async () => {
    jest.restoreAllMocks();
    await t?.close();
  });

  describe('linking', () => {
    it('creates a t.me link with a 32-character token and stores only its hash', async () => {
      const { auth, id } = await newUser();
      const { token, body } = await linkToken(auth);
      expect(body).toEqual({
        url: `https://t.me/YoniTripGuideBot?start=${token}`,
        expiresInSeconds: 600,
      });
      expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);

      const docs = await connection
        .collection('telegram_link_tokens')
        .find({ userId: new Types.ObjectId(id) })
        .toArray();
      expect(docs).toHaveLength(1);
      expect(docs[0].tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
      expect(JSON.stringify(docs)).not.toContain(token);
      const minutes = (docs[0].expiresAt.getTime() - Date.now()) / 60000;
      expect(minutes).toBeGreaterThan(9);
      expect(minutes).toBeLessThanOrEqual(10);
    });

    it('links a private chat with /start <token> and welcomes the user', async () => {
      const { auth } = await newUser();
      expect(await status(auth)).toEqual({
        enabled: true,
        linked: false,
        botUsername: 'YoniTripGuideBot',
      });
      const chatId = await link(auth);
      expect(texts(chatId)).toEqual([TEXTS.welcome]);
      expect(await status(auth)).toEqual({
        enabled: true,
        linked: true,
        botUsername: 'YoniTripGuideBot',
      });
    });

    it('uses a token once', async () => {
      const { auth } = await newUser();
      const { token } = await linkToken(auth);
      const first = nextChat++;
      const second = nextChat++;
      await webhook(message(first, `/start ${token}`));
      await webhook(message(second, `/start ${token}`));
      expect(texts(second)).toEqual([TEXTS.linkExpired]);
      // Still linked to the first chat only.
      await webhook(message(second, '/today'));
      expect(texts(second)).toEqual([TEXTS.linkExpired, TEXTS.notLinked]);
    });

    it('refuses an expired token', async () => {
      const { auth } = await newUser();
      const { token } = await linkToken(auth);
      await connection
        .collection('telegram_link_tokens')
        .updateOne(
          { tokenHash: createHash('sha256').update(token).digest('hex') },
          { $set: { expiresAt: new Date(Date.now() - 1000) } },
        );
      const chatId = nextChat++;
      await webhook(message(chatId, `/start ${token}`));
      expect(texts(chatId)).toEqual([TEXTS.linkExpired]);
      expect((await status(auth)).linked).toBe(false);
    });

    it('refuses a made-up token', async () => {
      const chatId = nextChat++;
      await webhook(message(chatId, `/start ${'A'.repeat(32)}`));
      await webhook(message(chatId, '/start <b>junk</b>'));
      expect(texts(chatId)).toEqual([TEXTS.linkExpired, TEXTS.linkExpired]);
    });

    it('ignores /start in a group (the token stays unused)', async () => {
      const { auth } = await newUser();
      const { token } = await linkToken(auth);
      const group = -nextChat++;
      const res = await webhook(message(group, `/start ${token}`, 'group'));
      expect(res.status).toBe(200);
      expect(t.telegram.calls).toEqual([]);
      expect((await status(auth)).linked).toBe(false);
      const chatId = nextChat++;
      await webhook(message(chatId, `/start ${token}`));
      expect(texts(chatId)).toEqual([TEXTS.welcome]);
    });

    it('gives a chat to the last user who linked it', async () => {
      const a = await newUser();
      const b = await newUser();
      const chatId = await link(a.auth);
      await link(b.auth, chatId);
      expect((await status(a.auth)).linked).toBe(false);
      expect((await status(b.auth)).linked).toBe(true);
    });

    it('moves a user to the new chat when they link again', async () => {
      const { auth } = await newUser();
      const oldChat = await link(auth);
      await link(auth);
      await webhook(message(oldChat, '/today'));
      expect(texts(oldChat).at(-1)).toBe(TEXTS.notLinked);
    });

    it('explains how to connect on /start without a token', async () => {
      const chatId = nextChat++;
      await webhook(message(chatId, '/start'));
      expect(texts(chatId)).toEqual([TEXTS.startUnlinked]);
    });

    it('unlinks with DELETE /telegram/link and with /stop', async () => {
      const { auth } = await newUser();
      await link(auth);
      keep(await http().delete('/telegram/link').set('Authorization', auth).expect(200));
      expect((await status(auth)).linked).toBe(false);

      const chatId = await link(auth);
      await webhook(message(chatId, '/stop'));
      expect(texts(chatId).at(-1)).toBe(TEXTS.stopped);
      expect((await status(auth)).linked).toBe(false);
    });

    it('needs a login for status, link-token and unlink', async () => {
      await http().get('/telegram/status').expect(401);
      await http().post('/telegram/link-token').expect(401);
      await http().delete('/telegram/link').expect(401);
    });

    it('limits link tokens to 5 a minute per user', async () => {
      const { auth } = await newUser();
      for (let i = 0; i < 5; i += 1) await linkToken(auth);
      await http().post('/telegram/link-token').set('Authorization', auth).expect(429);
      // Another user is not affected.
      await linkToken((await newUser()).auth);
    });
  });

  describe('webhook', () => {
    it('answers 403 with an empty body without the secret or with a wrong one', async () => {
      const chatId = nextChat++;
      for (const secret of [null, 'wrong_secret_0123456789', `${SECRET}x`, '']) {
        const res = await webhook(message(chatId, '/help'), secret);
        expect(res.status).toBe(403);
        expect(res.text).toBe('');
      }
      expect(t.telegram.calls).toEqual([]);
    });

    it('accepts Telegram extra fields (no validation error) and answers 200', async () => {
      const chatId = nextChat++;
      const body = message(chatId, '/help');
      const res = await webhook({
        ...body,
        message: {
          ...body.message,
          entities: [{ type: 'bot_command', offset: 0, length: 5 }],
          via_bot: {},
        },
        some_future_field: { nested: [1, 2] },
      });
      expect(res.status).toBe(200);
      expect(texts(chatId)).toEqual([UNLINKED_HELP]);
    });

    it('ignores a repeated update_id', async () => {
      const chatId = nextChat++;
      const body = message(chatId, '/help');
      await webhook(body);
      await webhook(body);
      expect(texts(chatId)).toEqual([UNLINKED_HELP]);
    });

    it('ignores unknown updates, non-text messages and channel posts with 200', async () => {
      const chatId = nextChat++;
      for (const body of [
        {
          update_id: nextUpdate++,
          edited_message: { chat: { id: chatId, type: 'private' }, text: '/help' },
        },
        {
          update_id: nextUpdate++,
          message: { chat: { id: chatId, type: 'private' }, sticker: { file_id: 'x' } },
        },
        {
          update_id: nextUpdate++,
          channel_post: { chat: { id: -5, type: 'channel' }, text: '/help' },
        },
        { update_id: nextUpdate++, my_chat_member: {} },
        { not_an_update: true },
        'just text',
      ]) {
        const res = await webhook(body);
        expect(res.status).toBe(200);
      }
      expect(t.telegram.calls).toEqual([]);
    });

    it('answers 200 even when handling fails', async () => {
      const chatId = nextChat++;
      t.telegram.failNext(new TelegramApiError('sendMessage', 'unavailable'));
      const res = await webhook(message(chatId, '/help'));
      expect(res.status).toBe(200);
    });

    it('ignores more than 20 messages a minute from one chat', async () => {
      const chatId = nextChat++;
      for (let i = 0; i < 25; i += 1) await webhook(message(chatId, '/help'));
      expect(texts(chatId)).toHaveLength(20);
    });

    it('answers an unknown command with a short help when linked, and asks to connect when not', async () => {
      const { auth } = await newUser();
      const chatId = await link(auth);
      await webhook(message(chatId, '/nothing'));
      expect(texts(chatId).at(-1)).toBe(TEXTS.unknown);
      // Free text is a question for the agent: without trips, the no-trips answer.
      await webhook(message(chatId, 'מה נשמע?'));
      expect(texts(chatId).at(-1)).toBe(TEXTS.noTrips);
      const stranger = nextChat++;
      for (const text of ['/today', '/tomorrow', '/schedule', '/stop', 'hello']) {
        await webhook(message(stranger, text));
      }
      expect(texts(stranger)).toEqual(Array(5).fill(TEXTS.notLinked));
      await webhook(message(stranger, '/help'));
      expect(texts(stranger).at(-1)).toBe(UNLINKED_HELP);
    });
  });

  describe('schedule commands', () => {
    /** A linked user with a Rome trip: day 1 two places and a block, day 2 a place, day 3 empty. */
    const setup = async () => {
      const user = await newUser();
      const tripId = await newTrip(user.auth);
      // The bank's GET puts the places in the server's memory (names without Google).
      await http().get(`/trips/${tripId}/places`).set('Authorization', user.auth).expect(200);
      await saveSchedule(user.auth, tripId, [
        { placeId: 'fake-03', dayIndex: 0, order: 1, time: '10:00', note: 'כרטיסים <מראש>' },
        { kind: 'block', blockType: 'AIRPORT_ARRIVAL', dayIndex: 0, order: 0, time: '08:00' },
        { placeId: 'fake-01', dayIndex: 0, order: 2 },
        { placeId: 'fake-04', dayIndex: 1, order: 0 },
        { kind: 'block', blockType: 'CUSTOM', title: 'ים & שמש', dayIndex: 1, order: 1 },
      ]);
      const chatId = await link(user.auth);
      t.telegram.reset();
      return { ...user, tripId, chatId };
    };

    it('/schedule sends every day, then the day buttons', async () => {
      const { tripId, chatId } = await setup();
      const lookup = jest.spyOn(t.app.get(PlaceLookupSource), 'lookup');
      await webhook(message(chatId, '/schedule'));
      const sent = texts(chatId);
      expect(sent).toHaveLength(5);
      expect(sent[0]).toBe('<b>הלוז לטיול לRome מוכן 🎒</b>');
      expect(sent[1].split('\n').slice(0, 2)).toEqual([TRIP_LINE_TEXT, '<b>יום שלישי 1.12</b>']);
      expect(sent[1]).toContain('<b>08:00</b> · ✈️ הגעה מהשדה');
      expect(sent[1]).toContain('Fake Museum of Old Coins</a>\n<i>כרטיסים &lt;מראש&gt;</i>');
      expect(sent[1].indexOf('הגעה מהשדה')).toBeLessThan(sent[1].indexOf('Museum'));
      expect(sent[1].indexOf('Museum')).toBeLessThan(sent[1].indexOf('Coffee'));
      expect(sent[1]).toContain('query_place_id=fake-03');
      expect(sent[1]).toContain(GOOGLE_SOURCE_LINE);
      expect(sent[2]).toContain('📌 ים &amp; שמש');
      expect(sent[3]).toBe(TRIP_LINE + '<b>יום חמישי 3.12</b>\n\nאין פעילויות ביום הזה');
      expect(sent[4]).toBe(TEXTS.pickDay);
      const last = t.telegram.calls.at(-1);
      expect(last?.method === 'sendMessage' && last.options.keyboard).toEqual([
        [
          { text: 'יום 1 · 1.12', callback_data: `d:${tripId}:0` },
          { text: 'יום 2 · 2.12', callback_data: `d:${tripId}:1` },
        ],
        [{ text: 'יום 3 · 3.12', callback_data: `d:${tripId}:2` }],
      ]);
      // Names in memory need no lookup: only fake-04 (a market, not in this trip's bank) is resolved.
      expect(lookup.mock.calls.map(([id]) => id)).toEqual(['fake-04']);
      expect(sent[2]).toContain('Fake Morning Market');
      lookup.mockRestore();
    });

    it('/today and /tomorrow send the right day in Asia/Jerusalem', async () => {
      const { chatId } = await setup();
      await webhook(message(chatId, '/today'));
      await webhook(message(chatId, '/tomorrow'));
      const [today, tomorrow] = texts(chatId);
      expect(today.split('\n').slice(0, 2)).toEqual([TRIP_LINE_TEXT, '<b>יום רביעי 2.12</b>']);
      expect(today).toContain('Fake Morning Market');
      expect(tomorrow).toBe(TRIP_LINE + '<b>יום חמישי 3.12</b>\n\nאין פעילויות ביום הזה');
    });

    /** Sets (or, with null, removes as on an old trip) the trip's stored zone. */
    const setZone = (tripId: string, zone: string | null) =>
      connection
        .collection('trips')
        .updateOne(
          { _id: new Types.ObjectId(tripId) },
          zone ? { $set: { destinationTimeZone: zone } } : { $unset: { destinationTimeZone: '' } },
        );
    const dayAt = async (chatId: number, command: string, iso: string) => {
      bot.now = () => new Date(iso);
      try {
        await webhook(message(chatId, command));
      } finally {
        bot.now = () => new Date('2026-12-02T10:00:00Z');
      }
      return texts(chatId).at(-1) as string;
    };

    it("/today and /tomorrow use the trip's own zone around midnight", async () => {
      // 11:30 UTC on Dec 1: already 00:30 on Dec 2 in Auckland, still 03:30 on Dec 1 in
      // Los Angeles (and 13:30 on Dec 1 in Jerusalem, the default).
      const instant = '2026-12-01T11:30:00Z';
      const east = await setup();
      await setZone(east.tripId, 'Pacific/Auckland');
      expect((await dayAt(east.chatId, '/today', instant)).split('\n')[1]).toBe(
        '<b>יום רביעי 2.12</b>',
      );
      expect((await dayAt(east.chatId, '/tomorrow', instant)).split('\n')[1]).toBe(
        '<b>יום חמישי 3.12</b>',
      );

      const west = await setup();
      await setZone(west.tripId, 'America/Los_Angeles');
      const today = await dayAt(west.chatId, '/today', instant);
      expect(today.split('\n')[1]).toBe('<b>יום שלישי 1.12</b>');
      // The schedule's own times are unchanged (local times at the destination).
      expect(today).toContain('<b>08:00</b> · ✈️ הגעה מהשדה');
      expect(today).toContain('<b>10:00</b>');
      expect((await dayAt(west.chatId, '/tomorrow', instant)).split('\n')[1]).toBe(
        '<b>יום רביעי 2.12</b>',
      );
    });

    it('an old trip without a zone uses TELEGRAM_DEFAULT_TIMEZONE (Jerusalem) near midnight', async () => {
      const { chatId, tripId } = await setup();
      await setZone(tripId, null);
      // 23:30 UTC on Dec 1 is 01:30 on Dec 2 in Jerusalem.
      bot.now = () => new Date('2026-12-01T23:30:00Z');
      try {
        await webhook(message(chatId, '/today'));
      } finally {
        bot.now = () => new Date('2026-12-02T10:00:00Z');
      }
      expect(texts(chatId)[0].split('\n').slice(0, 2)).toEqual([
        TRIP_LINE_TEXT,
        '<b>יום רביעי 2.12</b>',
      ]);
    });

    it('explains when the date is outside the trip', async () => {
      const { auth, chatId } = await setup();
      bot.now = () => new Date('2026-12-03T12:00:00Z');
      try {
        await webhook(message(chatId, '/tomorrow'));
      } finally {
        bot.now = () => new Date('2026-12-02T10:00:00Z');
      }
      expect(texts(chatId)).toEqual([
        'מחר (4.12) לא בתוך הטיול שבחרת: Rome, Italy · 1–3.12.\nאפשר ללחוץ על ״החלף טיול״, או על ״כל הלוז״ כדי לראות את כל הימים.',
      ]);
      expect(auth).toBeTruthy();
    });

    it('says there are no trips yet', async () => {
      const { auth } = await newUser();
      const chatId = await link(auth);
      await webhook(message(chatId, '/today'));
      expect(texts(chatId).at(-1)).toBe(TEXTS.noTrips);
    });

    it('a day button edits the message to that day', async () => {
      const { tripId, chatId } = await setup();
      await webhook(callback(chatId, `d:${tripId}:1`, 321));
      expect(t.telegram.calls[0]).toMatchObject({ method: 'answerCallbackQuery' });
      expect(t.telegram.calls[0]).not.toHaveProperty('text', expect.any(String));
      const edit = t.telegram.calls[1];
      expect(edit).toMatchObject({ method: 'editMessageText', chatId, messageId: 321 });
      expect(edit.method === 'editMessageText' && edit.html).toContain('Fake Morning Market');
    });

    it("a day button for another user's trip is refused", async () => {
      const owner = await setup();
      const other = await newUser();
      const otherChat = await link(other.auth);
      t.telegram.reset();
      await webhook(callback(otherChat, `d:${owner.tripId}:0`));
      expect(t.telegram.calls).toEqual([
        expect.objectContaining({ method: 'answerCallbackQuery', text: TEXTS.tripGone }),
      ]);
      // An unlinked chat gets the "connect first" answer.
      const stranger = nextChat++;
      t.telegram.reset();
      await webhook(callback(stranger, `d:${owner.tripId}:0`));
      expect(t.telegram.calls).toEqual([
        expect.objectContaining({ method: 'answerCallbackQuery', text: TEXTS.notLinked }),
      ]);
    });

    it('ignores a day that is not in the trip and junk button data', async () => {
      const { tripId, chatId } = await setup();
      await webhook(callback(chatId, `d:${tripId}:9`));
      await webhook(callback(chatId, 'drop table'));
      expect(t.telegram.calls.map((c) => c.method)).toEqual([
        'answerCallbackQuery',
        'answerCallbackQuery',
      ]);
    });
  });

  describe('Hebrew buttons', () => {
    /** The options of the last sendMessage to the chat. */
    const lastOptions = (chatId: number) =>
      t.telegram.calls
        .flatMap((c) => (c.method === 'sendMessage' && c.chatId === chatId ? [c.options] : []))
        .at(-1);

    it('sends the reply keyboard with the welcome, /start and help', async () => {
      const { auth } = await newUser();
      const chatId = await link(auth);
      expect(texts(chatId)).toEqual([TEXTS.welcome]);
      expect(lastOptions(chatId)).toEqual({ replyKeyboard: MAIN_KEYBOARD });
      expect(MAIN_KEYBOARD).toEqual([
        ['היום', 'מחר'],
        ['כל הלוז', 'עזרה'],
        ['החלף טיול', 'שיחה חדשה'],
      ]);
      await webhook(message(chatId, '/start'));
      expect(lastOptions(chatId)).toEqual({ replyKeyboard: MAIN_KEYBOARD });
      for (const text of ['/help', 'עזרה']) {
        await webhook(message(chatId, text));
        expect(texts(chatId).at(-1)).toBe(TEXTS.help);
        expect(lastOptions(chatId)).toEqual({ replyKeyboard: MAIN_KEYBOARD });
      }
    });

    it('each button runs its command', async () => {
      const user = await newUser();
      const tripId = await newTrip(user.auth);
      await saveSchedule(user.auth, tripId, [
        { kind: 'block', blockType: 'REST', dayIndex: 1, order: 0 },
        { kind: 'block', blockType: 'NAP', dayIndex: 2, order: 0 },
      ]);
      const chatId = await link(user.auth);
      t.telegram.reset();
      await webhook(message(chatId, 'היום'));
      expect(texts(chatId)).toEqual([TRIP_LINE + '<b>יום רביעי 2.12</b>\n\n• 😴 מנוחה']);
      t.telegram.reset();
      await webhook(message(chatId, ' \u200fמחר! '));
      expect(texts(chatId)).toEqual([TRIP_LINE + '<b>יום חמישי 3.12</b>\n\n• 🛌 שנ״צ']);
      t.telegram.reset();
      await webhook(message(chatId, 'כל הלוז'));
      expect(texts(chatId)).toHaveLength(5);
      expect(texts(chatId).at(-1)).toBe(TEXTS.pickDay);
      t.telegram.reset();
      // Not a button: a free question for the agent (the fake model's answer).
      await webhook(message(chatId, 'היום בבוקר'));
      expect(texts(chatId)).toEqual([FAKE_AGENT_TEXT]);
    });

    it('"ניתוק" unlinks and removes the keyboard', async () => {
      const { auth } = await newUser();
      const chatId = await link(auth);
      await webhook(message(chatId, 'ניתוק'));
      expect(texts(chatId).at(-1)).toBe(TEXTS.stopped);
      expect(lastOptions(chatId)).toEqual({ removeKeyboard: true });
      expect((await status(auth)).linked).toBe(false);
      // /stop does the same.
      const again = await link(auth);
      await webhook(message(again, '/stop'));
      expect(lastOptions(again)).toEqual({ removeKeyboard: true });
    });

    it('unlinked chats never get the keyboard', async () => {
      const chatId = nextChat++;
      for (const text of ['/start', '/help', 'עזרה', 'היום', 'ניתוק', `/start ${'B'.repeat(32)}`]) {
        await webhook(message(chatId, text));
      }
      const sends = t.telegram.calls.filter((c) => c.method === 'sendMessage');
      expect(sends).toHaveLength(6);
      for (const call of sends) {
        expect(call.method === 'sendMessage' && call.options.replyKeyboard).toBeFalsy();
      }
      expect(texts(chatId).slice(3, 5)).toEqual([TEXTS.notLinked, TEXTS.notLinked]);
    });

    it('no bot text names a slash command', () => {
      const all = [
        ...Object.values(TEXTS),
        outsideTripText('today', '4.12', 'Rome, Italy · 1–3.12'),
        outsideTripText('tomorrow', '4.12', 'Rome, Italy · 1–3.12'),
        chosenTripText('Rome, Italy · 1–3.12'),
        onlyTripText('Rome, Italy · 1–3.12'),
        scheduleReadyText('Rome'),
        ...MAIN_KEYBOARD.flat(),
      ].join('\n');
      for (const command of ['/today', '/tomorrow', '/schedule', '/stop', '/help', '/start']) {
        expect(all).not.toContain(command);
      }
    });
  });

  describe('trip selection', () => {
    const LISBON = { startDate: '2027-01-10', endDate: '2027-01-12' };
    const addTrip = async (auth: string, city: string, country: string, dates: object) => {
      const res = await http()
        .post('/trips')
        .set('Authorization', auth)
        .send({
          destinationCity: city,
          destinationCountry: country,
          hotelName: 'Test Hotel',
          lat: FAKE_CENTER.lat,
          lng: FAKE_CENTER.lng,
          ...dates,
          purposes: ['culture'],
          interests: ['museums'],
        })
        .expect(201);
      return res.body._id as string;
    };
    /** A linked user with Rome (Dec 1-3 2026, includes "today") and Lisbon (Jan 10-12 2027). */
    const twoTrips = async () => {
      const user = await newUser();
      const rome = await newTrip(user.auth);
      await saveSchedule(user.auth, rome, [
        { kind: 'block', blockType: 'REST', dayIndex: 1, order: 0 },
      ]);
      const lisbon = await addTrip(user.auth, 'Lisbon', 'Portugal', LISBON);
      const chatId = await link(user.auth);
      t.telegram.reset();
      return { ...user, rome, lisbon, chatId };
    };
    const lastCall = () => t.telegram.calls.at(-1);
    const selected = async (userId: string) =>
      (
        await connection
          .collection('telegram_links')
          .findOne({ userId: new Types.ObjectId(userId) })
      )?.selectedTripId?.toString();

    it('asks which trip instead of guessing, with one button per trip (year shown)', async () => {
      const { chatId, rome, lisbon } = await twoTrips();
      await webhook(message(chatId, 'היום'));
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
      const call = lastCall();
      expect(call?.method === 'sendMessage' && call.options.keyboard).toEqual([
        [{ text: 'Rome, Italy · 1–3.12.2026', callback_data: `t:${rome}` }],
        [{ text: 'Lisbon, Portugal · 10–12.1.2027', callback_data: `t:${lisbon}` }],
      ]);
    });

    it('a trip button saves the choice, edits the message and runs the waiting command', async () => {
      const { id, chatId, rome } = await twoTrips();
      await webhook(message(chatId, 'כל הלוז'));
      t.telegram.reset();
      await webhook(callback(chatId, `t:${rome}`, 77));
      expect(t.telegram.calls[0]).toMatchObject({ method: 'answerCallbackQuery' });
      expect(t.telegram.calls[1]).toMatchObject({
        method: 'editMessageText',
        messageId: 77,
        html: 'בחרת: Rome, Italy · 1–3.12.2026',
      });
      const sent = texts(chatId);
      expect(sent).toHaveLength(5);
      expect(sent[1].startsWith('טיול: Rome, Italy · 1–3.12.2026\n<b>יום שלישי 1.12</b>')).toBe(
        true,
      );
      expect(sent[2]).toContain('😴 מנוחה');
      expect(await selected(id)).toBe(rome);

      // Remembered: the next command does not ask again.
      t.telegram.reset();
      await webhook(message(chatId, 'היום'));
      expect(texts(chatId)).toEqual([
        'טיול: Rome, Italy · 1–3.12.2026\n<b>יום רביעי 2.12</b>\n\n• 😴 מנוחה',
      ]);
    });

    it('sends "בחרת" as a new message when the choice message cannot be edited', async () => {
      const { chatId, lisbon } = await twoTrips();
      t.telegram.failOn(
        'editMessageText',
        new TelegramApiError(
          'editMessageText',
          'rejected',
          "Bad Request: message can't be edited",
          400,
        ),
      );
      await webhook(callback(chatId, `t:${lisbon}`));
      expect(texts(chatId)).toEqual(['בחרת: Lisbon, Portugal · 10–12.1.2027']);
    });

    it('"היום" outside the selected trip names it and offers to switch', async () => {
      const { chatId, lisbon } = await twoTrips();
      await webhook(message(chatId, 'היום'));
      t.telegram.reset();
      await webhook(callback(chatId, `t:${lisbon}`));
      expect(texts(chatId)).toEqual([
        'היום (2.12) לא בתוך הטיול שבחרת: Lisbon, Portugal · 10–12.1.2027.\nאפשר ללחוץ על ״החלף טיול״, או על ״כל הלוז״ כדי לראות את כל הימים.',
      ]);
    });

    it('the waiting command expires after 10 minutes', async () => {
      const { id, chatId, rome } = await twoTrips();
      await webhook(message(chatId, 'היום'));
      t.telegram.reset();
      bot.now = () => new Date('2026-12-02T10:11:00Z');
      try {
        await webhook(callback(chatId, `t:${rome}`));
      } finally {
        bot.now = () => new Date('2026-12-02T10:00:00Z');
      }
      expect(t.telegram.calls.map((c) => c.method)).toEqual([
        'answerCallbackQuery',
        'editMessageText',
      ]);
      expect(await selected(id)).toBe(rome);
    });

    it('"החלף טיול" offers the trips again, or says there is only one', async () => {
      const { chatId, rome } = await twoTrips();
      await webhook(message(chatId, 'היום'));
      await webhook(callback(chatId, `t:${rome}`));
      t.telegram.reset();
      await webhook(message(chatId, 'החלף טיול'));
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
      // No command waits: choosing only confirms.
      t.telegram.reset();
      await webhook(callback(chatId, `t:${rome}`));
      expect(t.telegram.calls.map((c) => c.method)).toEqual([
        'answerCallbackQuery',
        'editMessageText',
      ]);

      const single = await newUser();
      await newTrip(single.auth);
      const singleChat = await link(single.auth);
      await webhook(message(singleChat, 'החלף טיול'));
      expect(texts(singleChat).at(-1)).toBe('יש לך רק טיול אחד: Rome, Italy · 1–3.12');

      const none = await newUser();
      const noneChat = await link(none.auth);
      await webhook(message(noneChat, 'החלף טיול'));
      expect(texts(noneChat).at(-1)).toBe('אין עדיין טיולים. אפשר ליצור אחד באתר.');
    });

    it("rejects another user's trip in a trip button", async () => {
      const owner = await twoTrips();
      const other = await twoTrips();
      await webhook(message(other.chatId, 'היום'));
      t.telegram.reset();
      await webhook(callback(other.chatId, `t:${owner.rome}`));
      expect(t.telegram.calls).toEqual([
        expect.objectContaining({ method: 'answerCallbackQuery', text: TEXTS.tripGone }),
      ]);
      expect(await selected(other.id)).toBeUndefined();
    });

    it('asks again, without errors, when the selected trip was deleted', async () => {
      const { auth, chatId, rome } = await twoTrips();
      await addTrip(auth, 'Paris', 'France', { startDate: '2027-02-01', endDate: '2027-02-02' });
      await webhook(message(chatId, 'היום'));
      await webhook(callback(chatId, `t:${rome}`));
      await http().delete(`/trips/${rome}`).set('Authorization', auth).expect(204);
      t.telegram.reset();
      await webhook(message(chatId, 'היום'));
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
      const call = lastCall();
      expect(call?.method === 'sendMessage' && call.options.keyboard).toHaveLength(2);
    });

    it('sending from the website selects that trip', async () => {
      const { id, auth, chatId, lisbon } = await twoTrips();
      await saveSchedule(auth, lisbon, [
        { kind: 'block', blockType: 'NAP', dayIndex: 0, order: 0 },
      ]);
      keep(
        await http().post(`/trips/${lisbon}/schedule/send`).set('Authorization', auth).expect(200),
      );
      expect(texts(chatId)[1].startsWith('טיול: Lisbon, Portugal · 10–12.1.2027\n')).toBe(true);
      expect(await selected(id)).toBe(lisbon);
      t.telegram.reset();
      await webhook(message(chatId, 'מחר'));
      expect(texts(chatId)[0]).toContain('לא בתוך הטיול שבחרת: Lisbon, Portugal');
    });
  });

  describe('POST /trips/:id/schedule/send', () => {
    const send = (auth: string | null, tripId: string) => {
      const req = http().post(`/trips/${tripId}/schedule/send`);
      if (auth) req.set('Authorization', auth);
      return req;
    };

    it('needs a login (401) and the owner (404)', async () => {
      const owner = await newUser();
      const tripId = await newTrip(owner.auth);
      await send(null, tripId).expect(401);
      const other = await newUser();
      await link(other.auth);
      keep(await send(other.auth, tripId).expect(404));
      keep(await send(owner.auth, new Types.ObjectId().toString()).expect(404));
    });

    it('answers 409 NOT_LINKED, then 409 EMPTY_SCHEDULE', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      const notLinked = keep(await send(auth, tripId).expect(409));
      expect(notLinked.body.code).toBe('NOT_LINKED');
      await link(auth);
      const empty = keep(await send(auth, tripId).expect(409));
      expect(empty.body.code).toBe('EMPTY_SCHEDULE');
    });

    it('sends the intro and every day in order', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      await saveSchedule(auth, tripId, [
        { placeId: 'fake-02', dayIndex: 2, order: 0, time: '19:00' },
        { kind: 'block', blockType: 'NAP', dayIndex: 0, order: 0 },
      ]);
      const chatId = await link(auth);
      t.telegram.reset();
      const res = keep(await send(auth, tripId).expect(200));
      expect(res.body).toEqual({ sentDays: 3, messages: 5 });
      const sent = texts(chatId);
      expect(sent[0]).toBe('<b>הלוז לטיול לRome מוכן 🎒</b>');
      expect(sent[1]).toBe(TRIP_LINE + '<b>יום שלישי 1.12</b>\n\n• 🛌 שנ״צ');
      expect(sent[2]).toContain('אין פעילויות ביום הזה');
      // Not in memory (no bank GET): the name comes from the resolve service.
      expect(sent[3]).toContain('<b>19:00</b> · <a href=');
      expect(sent[3]).toContain('Fake Street Pizza Stand');
      expect(sent[3]).toContain(GOOGLE_SOURCE_LINE);
      expect(sent[4]).toBe(TEXTS.pickDay);
    });

    it('shows an unavailable name when the place cannot be found, and a lookup error never breaks it', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      await saveSchedule(auth, tripId, [
        { placeId: 'ChIJunknownPlace_123', dayIndex: 0, order: 0 },
        { placeId: 'fake-03', dayIndex: 0, order: 1 },
      ]);
      const chatId = await link(auth);
      t.telegram.reset();
      const lookup = jest
        .spyOn(t.app.get(PlaceLookupSource), 'lookup')
        .mockRejectedValue(new Error('Google is down'));
      keep(await send(auth, tripId).expect(200));
      lookup.mockRestore();
      const day = texts(chatId)[1];
      expect(day.split(UNKNOWN_PLACE_NAME)).toHaveLength(3);
      expect(day).toContain('query_place_id=ChIJunknownPlace_123');
    });

    it('stops with TELEGRAM_UNAVAILABLE when the bot is blocked (the link stays)', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      await saveSchedule(auth, tripId, [
        { kind: 'block', blockType: 'REST', dayIndex: 0, order: 0 },
      ]);
      await link(auth);
      t.telegram.reset();
      t.telegram.failNext(
        new TelegramApiError(
          'sendMessage',
          'blocked',
          'Forbidden: bot was blocked by the user',
          403,
        ),
      );
      const res = keep(await send(auth, tripId).expect(502));
      expect(res.body).toMatchObject({
        code: 'TELEGRAM_UNAVAILABLE',
        unlinked: false,
        sentMessages: 0,
      });
      expect((await status(auth)).linked).toBe(true);
    });

    it('unlinks when Telegram says the chat is gone', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      await saveSchedule(auth, tripId, [
        { kind: 'block', blockType: 'REST', dayIndex: 0, order: 0 },
      ]);
      await link(auth);
      t.telegram.reset();
      t.telegram.failNext(
        new TelegramApiError('sendMessage', 'chat_gone', 'Bad Request: chat not found', 400),
      );
      const res = keep(await send(auth, tripId).expect(502));
      expect(res.body).toMatchObject({ code: 'TELEGRAM_UNAVAILABLE', unlinked: true });
      expect((await status(auth)).linked).toBe(false);
    });

    it('limits sending to 5 a minute per user', async () => {
      const { auth } = await newUser();
      const tripId = await newTrip(auth);
      await saveSchedule(auth, tripId, [
        { kind: 'block', blockType: 'REST', dayIndex: 0, order: 0 },
      ]);
      await link(auth);
      for (let i = 0; i < 5; i += 1) await send(auth, tripId).expect(200);
      await send(auth, tripId).expect(429);
    });
  });

  describe('secrets', () => {
    it('never shows the bot token, the webhook secret or a link token in responses or logs', async () => {
      // A failure path with a log line, so the check covers more than happy paths.
      const chatId = nextChat++;
      t.telegram.failNext(new TelegramApiError('sendMessage', 'unavailable'));
      await webhook(message(chatId, '/help'));

      expect(seen.length).toBeGreaterThan(50);
      expect(linkTokens.length).toBeGreaterThan(10);
      const all = seen.join('\n');
      expect(all).not.toContain(BOT_TOKEN);
      expect(all).not.toContain(BOT_TOKEN.split(':')[1]);
      expect(all).not.toContain(SECRET);
      // Link tokens appear only in the link-token answers themselves (the t.me link).
      const withoutLinkAnswers = seen.filter((line) => !line.includes('"url":"https://t.me/'));
      for (const token of linkTokens) {
        expect(withoutLinkAnswers.join('\n')).not.toContain(token);
      }
    });
  });
});
