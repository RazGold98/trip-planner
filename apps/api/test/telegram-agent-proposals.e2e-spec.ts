import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { PlaceDetailsSource } from '../src/places/place-details.service';
import { ScheduleService } from '../src/schedule/schedule.service';
import { TelegramAgentProposal } from '../src/telegram-agent/proposals';
import { TelegramAgentService } from '../src/telegram-agent/telegram-agent.service';
import { TelegramBotService } from '../src/telegram/telegram-bot.service';
import { MAIN_KEYBOARD, PROPOSAL_TEXTS, TEXTS } from '../src/telegram/telegram-texts';
import { TelegramApiError } from '../src/telegram/telegram.client';
import { TelegramService } from '../src/telegram/telegram.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

const BOT_TOKEN = '123456789:AAFakeTokenForE2eTestsOnly_abcdefgh';
const SECRET = 'e2e_proposal_webhook_secret_0123456789';
const NOW = new Date('2026-12-02T10:00:00Z');

/** Proposals through the webhook: preview, buttons, approve once, version check (MongoDB). */
describe('Telegram agent proposals (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let bot: TelegramBotService;
  let users = 0;
  let nextChat = 7000;
  let nextUpdate = 1;
  const logs: string[] = [];

  const http = () => request(t.app.getHttpServer());
  const newUser = async () => {
    users += 1;
    const user = await t.app.get(UsersService).create(`prop${users}@example.com`, 'not-a-hash');
    const id = user.id as string;
    return {
      id,
      auth: `Bearer ${await t.app.get(JwtService).signAsync({ sub: id, email: user.email })}`,
    };
  };
  const newTrip = async (
    auth: string,
    dates = { startDate: '2026-12-01', endDate: '2026-12-03' },
  ) =>
    (
      await http()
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
        .expect(201)
    ).body._id as string;
  const getSchedule = async (auth: string, tripId: string) =>
    (await http().get(`/trips/${tripId}/schedule`).set('Authorization', auth).expect(200)).body as {
      version: number;
      items: { itemId: string; placeId?: string; dayIndex: number; order: number; time?: string }[];
    };
  const webhook = async (body: unknown) => {
    await http()
      .post('/telegram/webhook')
      .set('X-Telegram-Bot-Api-Secret-Token', SECRET)
      .send(body as object)
      .expect(200);
    await bot.idle();
  };
  const message = (chatId: number, text: string) => ({
    update_id: nextUpdate++,
    message: { message_id: 1, chat: { id: chatId, type: 'private' }, date: 1, text },
  });
  const callback = (chatId: number, data: string, messageId = 300) => ({
    update_id: nextUpdate++,
    callback_query: {
      id: `cb${nextUpdate}`,
      data,
      message: { message_id: messageId, chat: { id: chatId, type: 'private' }, date: 1, text: 'x' },
    },
  });
  const link = async (auth: string, chatId = nextChat++) => {
    const res = await http().post('/telegram/link-token').set('Authorization', auth).expect(201);
    const token = new URL(res.body.url).searchParams.get('start') as string;
    await webhook(message(chatId, `/start ${token}`));
    return chatId;
  };
  const texts = (chatId: number) => t.telegram.sentTexts(chatId);

  /** A linked user, one trip, the museum (day 0, 10:00) and the café (day 1, 09:00). */
  const ready = async () => {
    const user = await newUser();
    const tripId = await newTrip(user.auth);
    await http()
      .put(`/trips/${tripId}/schedule`)
      .set('Authorization', user.auth)
      .send({
        version: 0,
        items: [
          { placeId: 'fake-03', dayIndex: 0, order: 0, time: '10:00' },
          { placeId: 'fake-01', dayIndex: 1, order: 0, time: '09:00' },
        ],
      })
      .expect(200);
    const chatId = await link(user.auth);
    const schedule = await getSchedule(user.auth, tripId);
    const museum = schedule.items.find((i) => i.placeId === 'fake-03')?.itemId as string;
    t.telegram.reset();
    t.llm.reset();
    return { ...user, tripId, chatId, museum };
  };
  /** Asks to move the museum to day 2 (the model proposes); returns the proposal id. */
  const proposeMove = async (chatId: number, museum: string) => {
    t.llm.scriptTools({
      type: 'tool_calls',
      calls: [{ name: 'propose_move', arguments: { itemId: museum, toDayIndex: 2 } }],
    });
    await webhook(message(chatId, 'תעביר את המוזיאון ליום השלישי'));
    const sent = t.telegram.calls.findLast((c) => c.method === 'sendMessage');
    const keyboard = sent?.method === 'sendMessage' ? sent.options.keyboard : undefined;
    const data = keyboard?.[0]?.[0]?.callback_data ?? '';
    return data.replace('p:ok:', '');
  };

  beforeAll(async () => {
    t = await createTestApp({
      TELEGRAM_BOT_TOKEN: BOT_TOKEN,
      TELEGRAM_WEBHOOK_SECRET: SECRET,
      TELEGRAM_BOT_USERNAME: 'YoniTripGuideBot',
      TELEGRAM_DEFAULT_TIMEZONE: 'Asia/Jerusalem',
      LLM_BOT_MAX_REQUESTS_PER_DAY: '1000',
    });
    connection = t.app.get<Connection>(getConnectionToken());
    bot = t.app.get(TelegramBotService);
    bot.now = () => NOW;
    t.app.get(TelegramAgentService).now = () => NOW;
    t.app.get(TelegramService).pauseMs = 0;
    for (const level of ['log', 'warn', 'debug'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logs.push(args.map(String).join(' '));
      });
    }
  });

  beforeEach(() => {
    t.telegram.reset();
    t.llm.reset();
  });

  afterAll(async () => {
    jest.restoreAllMocks();
    await t?.close();
  });

  it('sends the code-built preview with "אשר ✓" / "בטל"; the proposal stores ids only', async () => {
    const { chatId, museum, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    expect(id).toMatch(/^[A-Za-z0-9_-]{16}$/);
    const sent = t.telegram.calls.findLast((c) => c.method === 'sendMessage');
    expect(sent).toMatchObject({
      html: [
        'הצעה לשינוי בלוז:',
        '🔀 להעביר את Fake Museum of Old Coins מיום שלישי 1.12 (10:00) ליום חמישי 3.12 בשעה 10:00',
        '',
        'מקור: Google Maps',
        '',
        'לאשר את השינוי?',
      ].join('\n'),
      options: {
        keyboard: [
          [
            { text: 'אשר ✓', callback_data: `p:ok:${id}` },
            { text: 'בטל', callback_data: `p:no:${id}` },
          ],
        ],
      },
    });
    const doc = await connection.collection('telegram_agent_proposals').findOne({ proposalId: id });
    expect(Object.keys(doc ?? {}).sort()).toEqual([
      '_id',
      'baseScheduleVersion',
      'chatId',
      'createdAt',
      'messageId',
      'operation',
      'payload',
      'proposalId',
      'status',
      'tripId',
      'updatedAt',
      'userId',
    ]);
    expect(doc).toMatchObject({
      chatId,
      tripId: new Types.ObjectId(tripId),
      operation: 'move',
      payload: { itemId: museum, toDayIndex: 2 },
      baseScheduleVersion: 1,
      status: 'pending',
    });
    expect(JSON.stringify(doc)).not.toContain('Museum');
    // Mongoose builds indexes in the background: wait for them.
    await connection.model(TelegramAgentProposal.name).init();
    const indexes = await connection.collection('telegram_agent_proposals').indexes();
    expect(indexes.find((i) => i.key.createdAt === 1)?.expireAfterSeconds).toBe(900);
    expect(indexes.find((i) => i.key.proposalId === 1)?.unique).toBe(true);
  });

  it('approve: applied once through the schedule service, buttons removed, no LLM call', async () => {
    const { chatId, museum, auth, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    const llmCalls = t.llm.toolRequests.length;
    t.telegram.reset();
    await webhook(callback(chatId, `p:ok:${id}`, 321));
    expect(t.telegram.calls.map((c) => c.method)).toEqual([
      'answerCallbackQuery',
      'removeInlineKeyboard',
      'sendMessage',
    ]);
    expect(t.telegram.calls[1]).toMatchObject({ chatId, messageId: 321 });
    expect(texts(chatId)).toEqual([
      'עודכן ✓ הועבר: Fake Museum of Old Coins, ליום חמישי 3.12 בשעה 10:00',
    ]);
    const schedule = await getSchedule(auth, tripId);
    expect(schedule.version).toBe(2);
    expect(schedule.items.find((i) => i.itemId === museum)).toMatchObject({
      dayIndex: 2,
      time: '10:00',
    });
    expect(t.llm.toolRequests).toHaveLength(llmCalls);
    const doc = await connection.collection('telegram_agent_proposals').findOne({ proposalId: id });
    expect(doc?.status).toBe('applied');
    // The memory knows what changed (ids only).
    const memory = await connection.collection('telegram_agent_memory').findOne({ chatId });
    expect(memory?.messages.at(-1).text).toBe(`(עדכון שאושר: הפריט ${museum} הועבר ליום 3)`);

    // A second tap: polite refusal, nothing applied again.
    t.telegram.reset();
    await webhook(callback(chatId, `p:ok:${id}`, 321));
    expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.stale]);
    expect((await getSchedule(auth, tripId)).version).toBe(2);
  });

  it('concurrent taps apply only once (atomic pending -> applying)', async () => {
    const { chatId, museum, auth, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    t.telegram.reset();
    await Promise.all(
      [1, 2, 3].map(() =>
        http()
          .post('/telegram/webhook')
          .set('X-Telegram-Bot-Api-Secret-Token', SECRET)
          .send(callback(chatId, `p:ok:${id}`))
          .expect(200),
      ),
    );
    await bot.idle();
    expect(texts(chatId).filter((text) => text.startsWith('עודכן ✓'))).toHaveLength(1);
    expect(texts(chatId).filter((text) => text === PROPOSAL_TEXTS.stale)).toHaveLength(2);
    expect((await getSchedule(auth, tripId)).version).toBe(2);
  });

  it('a schedule changed on the website in the meantime is not overwritten', async () => {
    const { chatId, museum, auth, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    const current = await getSchedule(auth, tripId);
    await http()
      .put(`/trips/${tripId}/schedule`)
      .set('Authorization', auth)
      .send({
        version: current.version,
        items: current.items
          .map(({ itemId, placeId, dayIndex, order, time }) => ({
            itemId,
            placeId,
            dayIndex,
            order,
            time,
          }))
          .concat([{ placeId: 'fake-06', dayIndex: 1, order: 1 } as never]),
      })
      .expect(200);
    t.telegram.reset();
    await webhook(callback(chatId, `p:ok:${id}`));
    expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.changed]);
    const after = await getSchedule(auth, tripId);
    expect(after.version).toBe(2);
    expect(after.items.find((i) => i.itemId === museum)?.dayIndex).toBe(0);
    const doc = await connection.collection('telegram_agent_proposals').findOne({ proposalId: id });
    expect(doc?.status).toBe('expired');
  });

  it('a tap from another chat (another user) is refused, and the owner can still approve', async () => {
    const owner = await ready();
    const other = await ready();
    const id = await proposeMove(owner.chatId, owner.museum);
    t.telegram.reset();
    await webhook(callback(other.chatId, `p:ok:${id}`));
    expect(texts(other.chatId)).toEqual([PROPOSAL_TEXTS.stale]);
    expect((await getSchedule(owner.auth, owner.tripId)).version).toBe(1);
    await webhook(callback(owner.chatId, `p:ok:${id}`));
    expect((await getSchedule(owner.auth, owner.tripId)).version).toBe(2);
  });

  it('an unlinked chat tapping a proposal gets the "not linked" text', async () => {
    const owner = await ready();
    const id = await proposeMove(owner.chatId, owner.museum);
    const stranger = nextChat++;
    await webhook(callback(stranger, `p:ok:${id}`));
    expect(texts(stranger)).toEqual([TEXTS.notLinked]);
    expect((await getSchedule(owner.auth, owner.tripId)).version).toBe(1);
  });

  it('cancel: nothing changes, buttons removed, later approve refused', async () => {
    const { chatId, museum, auth, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    t.telegram.reset();
    await webhook(callback(chatId, `p:no:${id}`));
    expect(t.telegram.calls.map((c) => c.method)).toEqual([
      'answerCallbackQuery',
      'removeInlineKeyboard',
      'sendMessage',
    ]);
    expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.cancelled]);
    await webhook(callback(chatId, `p:ok:${id}`));
    expect(texts(chatId).at(-1)).toBe(PROPOSAL_TEXTS.stale);
    expect((await getSchedule(auth, tripId)).version).toBe(1);
  });

  it('an old proposal (15 minutes) is expired', async () => {
    const { chatId, museum, auth, tripId } = await ready();
    const id = await proposeMove(chatId, museum);
    await connection
      .collection('telegram_agent_proposals')
      .updateOne(
        { proposalId: id },
        { $set: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } },
      );
    t.telegram.reset();
    await webhook(callback(chatId, `p:ok:${id}`));
    expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.stale]);
    expect((await getSchedule(auth, tripId)).version).toBe(1);
  });

  it('a new proposal replaces the previous one', async () => {
    const { chatId, museum } = await ready();
    const first = await proposeMove(chatId, museum);
    const second = await proposeMove(chatId, museum);
    const statuses = await connection
      .collection('telegram_agent_proposals')
      .find({ chatId })
      .toArray();
    expect(Object.fromEntries(statuses.map((d) => [d.proposalId, d.status]))).toEqual({
      [first]: 'cancelled',
      [second]: 'pending',
    });
  });

  describe('follow-up hardening', () => {
    const proposalDoc = (proposalId: string) =>
      connection.collection('telegram_agent_proposals').findOne({ proposalId });

    it('a save error other than 409: "failed", buttons removed, a short Hebrew message', async () => {
      const { chatId, museum, auth, tripId } = await ready();
      const id = await proposeMove(chatId, museum);
      const spy = jest
        .spyOn(t.app.get(ScheduleService), 'save')
        .mockRejectedValueOnce(new Error('connection lost'));
      t.telegram.reset();
      await webhook(callback(chatId, `p:ok:${id}`, 444));
      spy.mockRestore();
      expect(t.telegram.calls.map((c) => c.method)).toEqual([
        'answerCallbackQuery',
        'removeInlineKeyboard',
        'sendMessage',
      ]);
      expect(t.telegram.calls[1]).toMatchObject({ messageId: 444 });
      expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.failed]);
      expect((await proposalDoc(id))?.status).toBe('failed');
      expect((await getSchedule(auth, tripId)).version).toBe(1);
    });

    it('a proposal left in "applying" by a crash (old updatedAt) is expired on the next tap', async () => {
      const { chatId, museum, auth, tripId } = await ready();
      const id = await proposeMove(chatId, museum);
      await connection
        .collection('telegram_agent_proposals')
        .updateOne(
          { proposalId: id },
          { $set: { status: 'applying', updatedAt: new Date(Date.now() - 31_000) } },
        );
      t.telegram.reset();
      await webhook(callback(chatId, `p:ok:${id}`));
      expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.stale]);
      expect(t.telegram.calls.some((c) => c.method === 'removeInlineKeyboard')).toBe(true);
      expect((await proposalDoc(id))?.status).toBe('expired');
      expect((await getSchedule(auth, tripId)).version).toBe(1);
    });

    it('items after the last trip day (dates shortened): propose refuses, approve refuses', async () => {
      const { chatId, museum, auth, tripId } = await ready();
      const id = await proposeMove(chatId, museum);
      // The trip now ends on Dec 1: the café (Dec 2) is after the last day.
      await http()
        .patch(`/trips/${tripId}`)
        .set('Authorization', auth)
        .send({ endDate: '2026-12-01' })
        .expect(200);
      t.telegram.reset();
      await webhook(callback(chatId, `p:ok:${id}`));
      expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.outsideTrip]);
      expect((await proposalDoc(id))?.status).toBe('expired');
      // Nothing saved: the café (now after the last day) is still stored.
      const stored = await connection
        .collection('trip_schedules')
        .findOne({ tripId: new Types.ObjectId(tripId) });
      expect(stored?.version).toBe(1);
      expect(stored?.items).toHaveLength(2);

      t.llm.reset();
      t.llm.scriptTools(
        { type: 'tool_calls', calls: [{ name: 'propose_remove', arguments: { itemId: museum } }] },
        { type: 'text', text: 'אי אפשר כרגע.' },
      );
      await webhook(message(chatId, 'תוריד את המוזיאון'));
      const tool = t.llm.toolRequests[1].messages.find((m) => m.role === 'tool');
      expect(JSON.parse(tool?.content ?? '{}')).toMatchObject({
        ok: false,
        error: 'schedule_has_items_outside_trip',
      });
      expect(
        await connection
          .collection('telegram_agent_proposals')
          .countDocuments({ chatId, status: 'pending' }),
      ).toBe(0);
    });

    it('a new proposal removes the buttons of the one it replaces', async () => {
      const { chatId, museum } = await ready();
      const first = await proposeMove(chatId, museum);
      const firstMessage = (await proposalDoc(first))?.messageId as number;
      expect(typeof firstMessage).toBe('number');
      t.telegram.reset();
      await proposeMove(chatId, museum);
      expect(t.telegram.calls.filter((c) => c.method === 'removeInlineKeyboard')).toEqual([
        { method: 'removeInlineKeyboard', chatId, messageId: firstMessage },
      ]);
      // A tap that still arrives on the old message: politely refused.
      t.telegram.reset();
      await webhook(callback(chatId, `p:ok:${first}`, firstMessage));
      expect(texts(chatId)).toEqual([PROPOSAL_TEXTS.stale]);
    });

    it('"שיחה חדשה" removes the buttons; a Telegram refusal is logged and ignored', async () => {
      const { chatId, museum } = await ready();
      const id = await proposeMove(chatId, museum);
      const messageId = (await proposalDoc(id))?.messageId as number;
      t.telegram.reset();
      t.telegram.failOn(
        'removeInlineKeyboard',
        new TelegramApiError('editMessageReplyMarkup', 'rejected', 'message is not modified', 400),
      );
      logs.length = 0;
      await webhook(message(chatId, 'שיחה חדשה'));
      expect(texts(chatId)).toEqual([TEXTS.newChat]);
      expect(logs).toContain('telegram proposal buttons not removed (rejected)');
      expect((await proposalDoc(id))?.status).toBe('cancelled');

      // Without an error the call is made with the stored message id.
      const again = await proposeMove(chatId, museum);
      const againMessage = (await proposalDoc(again))?.messageId as number;
      t.telegram.reset();
      await webhook(message(chatId, 'שיחה חדשה'));
      expect(t.telegram.calls[0]).toEqual({
        method: 'removeInlineKeyboard',
        chatId,
        messageId: againMessage,
      });
      expect(messageId).not.toBe(againMessage);
    });

    it('closed-hours warning from the fake place details (one lookup), none when the lookup fails', async () => {
      const { chatId } = await ready();
      const source = t.app.get(PlaceDetailsSource) as unknown as { detailCalls: string[] };
      const before = source.detailCalls.filter((id) => id === 'fake-06').length;
      // Dec 1 2026 is a Tuesday: the fake hours are Mon-Sat 09:00-18:00.
      t.llm.scriptTools({
        type: 'tool_calls',
        calls: [
          { name: 'search_nearby', arguments: { category: 'restaurants' } },
          { name: 'propose_add', arguments: { placeId: 'fake-06', dayIndex: 0, time: '20:00' } },
        ],
      });
      await webhook(message(chatId, 'תוסיף את המסעדה ביום הראשון ב-20:00'));
      expect(texts(chatId).at(-1)).toContain(PROPOSAL_TEXTS.closedWarning);
      expect(source.detailCalls.filter((id) => id === 'fake-06').length - before).toBe(1);

      // The café (fake-01) moved to 20:00 while Google fails: no warning, still proposed.
      const { chatId: other, auth, tripId } = await ready();
      const cafe = (await getSchedule(auth, tripId)).items.find((i) => i.placeId === 'fake-01');
      const spy = jest
        .spyOn(t.app.get(PlaceDetailsSource), 'getDetails')
        .mockRejectedValueOnce(new Error('google down'));
      t.llm.scriptTools({
        type: 'tool_calls',
        calls: [
          {
            name: 'propose_move',
            arguments: { itemId: cafe?.itemId, toDayIndex: 0, time: '20:00' },
          },
        ],
      });
      await webhook(message(other, 'תעביר את בית הקפה'));
      spy.mockRestore();
      expect(texts(other).at(-1)).toContain('🔀 להעביר את Fake Coffee Corner');
      expect(texts(other).at(-1)).not.toContain('⚠️');
    });
  });

  describe('"שיחה חדשה"', () => {
    it('clears the memory and the pending proposal; keeps the link and the selected trip', async () => {
      const { chatId, museum, auth, tripId, id } = await ready();
      await newTrip(auth, { startDate: '2027-01-01', endDate: '2027-01-02' });
      await webhook(callback(chatId, `t:${tripId}`));
      const proposalId = await proposeMove(chatId, museum);
      expect(
        await connection.collection('telegram_agent_memory').findOne({ chatId }),
      ).not.toBeNull();
      t.telegram.reset();
      await webhook(message(chatId, 'שיחה חדשה'));
      expect(t.telegram.calls.at(-1)).toMatchObject({
        method: 'sendMessage',
        html: TEXTS.newChat,
        options: { replyKeyboard: MAIN_KEYBOARD },
      });
      expect(await connection.collection('telegram_agent_memory').findOne({ chatId })).toBeNull();
      const proposal = await connection
        .collection('telegram_agent_proposals')
        .findOne({ proposalId });
      expect(proposal?.status).toBe('cancelled');
      const linkDoc = await connection
        .collection('telegram_links')
        .findOne({ userId: new Types.ObjectId(id) });
      expect(linkDoc).toMatchObject({ chatId, selectedTripId: new Types.ObjectId(tripId) });
      // Still linked, same trip: a button works without asking which trip.
      t.telegram.reset();
      await webhook(message(chatId, 'כל הלוז'));
      expect(texts(chatId)[0]).not.toBe(TEXTS.chooseTrip);
    });

    it('drops a question that waited for the trip choice', async () => {
      const user = await newUser();
      const first = await newTrip(user.auth);
      await newTrip(user.auth, { startDate: '2027-03-01', endDate: '2027-03-02' });
      const chatId = await link(user.auth);
      await webhook(message(chatId, 'מה יש לי מחר?'));
      await webhook(message(chatId, 'שיחה חדשה'));
      t.llm.reset();
      await webhook(callback(chatId, `t:${first}`));
      expect(t.llm.toolRequests).toHaveLength(0);
    });

    it('is in the keyboard and the help', () => {
      expect(MAIN_KEYBOARD.flat()).toContain('שיחה חדשה');
      expect(TEXTS.help).toContain('שיחה חדשה');
      expect(TEXTS.help).toContain('״תעביר את המוזיאון ליום השלישי״');
    });
  });
});
