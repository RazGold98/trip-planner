import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { FAKE_AGENT_TEXT } from '../src/llm/fake-llm.provider';
import type { LlmChatMessage } from '../src/llm/llm.types';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { AgentMemoryStore, MEMORY_MAX_MESSAGES } from '../src/telegram-agent/agent-memory';
import { AgentUsageStore, USER_DAILY_MESSAGES } from '../src/telegram-agent/agent-usage';
import { buildMapsUrl } from '../src/telegram-agent/maps-link';
import { TelegramAgentService } from '../src/telegram-agent/telegram-agent.service';
import { PENDING_TTL_MS } from '../src/telegram/telegram-bot.service';
import { escapeHtml } from '../src/telegram/telegram-format';
import { TelegramBotService } from '../src/telegram/telegram-bot.service';
import { AGENT_GOOGLE_SOURCE, TEXTS } from '../src/telegram/telegram-texts';
import { TelegramApiError } from '../src/telegram/telegram.client';
import { TelegramService } from '../src/telegram/telegram.service';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

const BOT_TOKEN = '123456789:AAFakeTokenForE2eTestsOnly_abcdefgh';
const SECRET = 'e2e_agent_webhook_secret_0123456789';
/** Midday Dec 2 2026 in Jerusalem: day 1 (index 1) of the Dec 1-3 test trips. */
const NOW = new Date('2026-12-02T10:00:00Z');

/** Free-text questions through the webhook: the agent with the app's real services. */
describe('Telegram agent (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let bot: TelegramBotService;
  let agent: TelegramAgentService;
  let users = 0;
  let nextChat = 5000;
  let nextUpdate = 1;
  const logs: string[] = [];

  const http = () => request(t.app.getHttpServer());
  const newUser = async () => {
    users += 1;
    const user = await t.app.get(UsersService).create(`agent${users}@example.com`, 'not-a-hash');
    const id = user.id as string;
    return {
      id,
      auth: `Bearer ${await t.app.get(JwtService).signAsync({ sub: id, email: user.email })}`,
    };
  };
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
  const callback = (chatId: number, data: string) => ({
    update_id: nextUpdate++,
    callback_query: {
      id: `cb${nextUpdate}`,
      data,
      message: { message_id: 9, chat: { id: chatId, type: 'private' }, date: 1, text: 'x' },
    },
  });
  const link = async (auth: string, chatId = nextChat++) => {
    const res = await http().post('/telegram/link-token').set('Authorization', auth).expect(201);
    const token = new URL(res.body.url).searchParams.get('start') as string;
    await webhook(message(chatId, `/start ${token}`));
    return chatId;
  };
  const texts = (chatId: number) => t.telegram.sentTexts(chatId);
  const toolMessages = (n: number) =>
    t.llm.toolRequests[n].messages.filter(
      (m): m is Extract<LlmChatMessage, { role: 'tool' }> => m.role === 'tool',
    );
  const toolResult = (n: number, i = 0) => JSON.parse(toolMessages(n)[i].content);

  /** A linked user with one trip (Dec 1-3) and a schedule with places and a block. */
  const ready = async () => {
    const user = await newUser();
    const tripId = await newTrip(user.auth);
    await saveSchedule(user.auth, tripId, [
      { placeId: 'fake-03', dayIndex: 0, order: 0, time: '10:00' },
      { kind: 'block', blockType: 'REST', dayIndex: 0, order: 1, time: '14:00' },
      { placeId: 'fake-01', dayIndex: 1, order: 0, time: '09:00', note: 'קפה של בוקר' },
    ]);
    const chatId = await link(user.auth);
    t.telegram.reset();
    t.llm.reset();
    return { ...user, tripId, chatId };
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
    agent = t.app.get(TelegramAgentService);
    bot.now = () => NOW;
    agent.now = () => NOW;
    t.app.get(TelegramService).pauseMs = 0;
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const) {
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

  describe('routing', () => {
    it('free text goes to the agent: "typing" first, then the escaped answer', async () => {
      const { chatId } = await ready();
      t.llm.scriptTools({ type: 'text', text: 'מחר <b>קפה</b> & מאפה' });
      await webhook(message(chatId, 'מה יש לי מחר?'));
      expect(t.telegram.calls.map((c) => c.method)).toEqual(['sendChatAction', 'sendMessage']);
      expect(t.telegram.calls[0]).toMatchObject({ chatId, action: 'typing' });
      expect(texts(chatId)).toEqual(['מחר &lt;b&gt;קפה&lt;/b&gt; &amp; מאפה']);
      expect(t.llm.toolRequests[0].messages).toEqual([{ role: 'user', content: 'מה יש לי מחר?' }]);
    });

    it('the buttons work as before, without the LLM', async () => {
      const { chatId } = await ready();
      for (const button of ['היום', 'מחר', 'כל הלוז', 'עזרה', 'החלף טיול']) {
        await webhook(message(chatId, button));
      }
      expect(t.llm.toolRequests).toHaveLength(0);
      expect(texts(chatId)).toContain(TEXTS.help);
      expect(TEXTS.help).toContain('״מה יש לי מחר?״');
    });

    it('an unlinked chat gets the "not linked" text, and no LLM call', async () => {
      const chatId = nextChat++;
      await webhook(message(chatId, 'מה פתוח עכשיו?'));
      expect(texts(chatId)).toEqual([TEXTS.notLinked]);
      expect(t.llm.toolRequests).toHaveLength(0);
    });

    it('several trips and no choice: the trip question first; after choosing, questions work', async () => {
      const user = await newUser();
      const first = await newTrip(user.auth);
      await newTrip(user.auth, { startDate: '2027-03-01', endDate: '2027-03-02' });
      const chatId = await link(user.auth);
      t.telegram.reset();
      await webhook(message(chatId, 'מה יש לי מחר?'));
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
      expect(t.llm.toolRequests).toHaveLength(0);
      await webhook(callback(chatId, `t:${first}`));
      t.llm.scriptTools({ type: 'text', text: 'תשובה' });
      await webhook(message(chatId, 'מה יש לי מחר?'));
      expect(texts(chatId).at(-1)).toBe('תשובה');
    });

    it('no trips: the no-trips text', async () => {
      const user = await newUser();
      const chatId = await link(user.auth);
      t.telegram.reset();
      await webhook(message(chatId, 'מה יש לי מחר?'));
      expect(texts(chatId)).toEqual([TEXTS.noTrips]);
    });

    it('a message over 500 characters asks to shorten it, with no LLM call', async () => {
      const { chatId } = await ready();
      await webhook(message(chatId, 'א'.repeat(501)));
      expect(texts(chatId)).toEqual([TEXTS.agentTooLong]);
      expect(t.llm.toolRequests).toHaveLength(0);
    });

    it('an LLM failure answers the fallback; a failing "typing" call does not matter; nothing throws', async () => {
      const { chatId } = await ready();
      t.llm.failWith();
      await webhook(message(chatId, 'שאלה'));
      expect(texts(chatId)).toEqual([TEXTS.agentFallback]);
      t.llm.reset();
      t.telegram.reset();
      t.telegram.failOn('sendChatAction', new TelegramApiError('sendChatAction', 'rate_limited'));
      t.llm.scriptTools({ type: 'text', text: 'בסדר' });
      await webhook(message(chatId, 'שאלה'));
      expect(texts(chatId)).toEqual(['בסדר']);
      // Even a failing answer message is only logged (the webhook already said 200).
      t.telegram.failOn('sendMessage', new TelegramApiError('sendMessage', 'unavailable'));
      t.llm.scriptTools({ type: 'text', text: 'x' });
      await expect(webhook(message(chatId, 'שאלה'))).resolves.toBeUndefined();
    });

    it('"typing" is sent again while the agent works longer', async () => {
      const { chatId } = await ready();
      bot.typingRefreshMs = 20;
      const original = agent.answer.bind(agent);
      const spy = jest.spyOn(agent, 'answer').mockImplementation(async (question) => {
        await new Promise((resolve) => setTimeout(resolve, 75));
        return original(question);
      });
      try {
        t.llm.scriptTools({ type: 'text', text: 'ok' });
        await webhook(message(chatId, 'שאלה ארוכה'));
      } finally {
        spy.mockRestore();
        bot.typingRefreshMs = 4000;
      }
      const typing = t.telegram.calls.filter((c) => c.method === 'sendChatAction');
      expect(typing.length).toBeGreaterThanOrEqual(3);
      expect(t.telegram.calls.at(-1)?.method).toBe('sendMessage');
    });
  });

  describe('tools with the app services (fake places, fake details)', () => {
    it('get_schedule: names from the place lookup, blocks and notes; source line added', async () => {
      const { chatId } = await ready();
      t.llm.scriptTools(
        { type: 'tool_calls', calls: [{ name: 'get_schedule', arguments: {} }] },
        { type: 'text', text: 'יום 1: מוזיאון. יום 2: קפה.' },
      );
      await webhook(message(chatId, 'מה בלוז?'));
      const result = toolResult(1);
      expect(result.ok).toBe(true);
      const uuid = expect.stringMatching(/^[0-9a-f-]{36}$/);
      expect(result.data.days[0].items).toEqual([
        {
          itemId: uuid,
          order: 0,
          kind: 'place',
          placeId: 'fake-03',
          name: 'Fake Museum of Old Coins',
          time: '10:00',
        },
        { itemId: uuid, order: 1, kind: 'block', blockType: 'REST', time: '14:00' },
      ]);
      expect(result.data.days[1].items[0]).toMatchObject({
        name: 'Fake Coffee Corner',
        note: 'קפה של בוקר',
      });
      expect(texts(chatId)).toEqual([`יום 1: מוזיאון. יום 2: קפה.\n\n${AGENT_GOOGLE_SOURCE}`]);
    });

    it('search_nearby, then get_place_info and check_opening_hours on a found place', async () => {
      const { chatId } = await ready();
      t.llm.scriptTools(
        {
          type: 'tool_calls',
          calls: [{ name: 'search_nearby', arguments: { category: 'museums', maxResults: 3 } }],
        },
        {
          type: 'tool_calls',
          calls: [
            { name: 'get_place_info', arguments: { placeId: 'fake-03' } },
            // Dec 2 2026 is a Wednesday: the fake hours are Mon-Sat 09:00-18:00.
            {
              name: 'check_opening_hours',
              arguments: { placeId: 'fake-03', dayIndex: 1, time: '17:30' },
            },
          ],
        },
        { type: 'text', text: 'המוזיאון פתוח עד 18:00.' },
      );
      await webhook(message(chatId, 'יש מוזיאון קרוב? הוא פתוח ב-17:30 מחר?'));
      const nearby = toolResult(1);
      expect(nearby.ok).toBe(true);
      expect(nearby.data.places[0]).toMatchObject({
        placeId: 'fake-03',
        name: 'Fake Museum of Old Coins',
        category: 'museums',
      });
      expect(nearby.data.places.length).toBeLessThanOrEqual(3);
      expect(toolResult(2, 1)).toMatchObject({
        ok: true,
        data: { placeId: 'fake-03', rating: 4.6 },
      });
      expect(toolResult(2, 2)).toMatchObject({
        ok: true,
        data: {
          status: 'closes_soon',
          closesAt: '18:00',
          day: 'יום רביעי 2.12',
          hoursThatDay: ['09:00–18:00'],
        },
      });
    });

    it("another user's trip is never reachable: the trip comes from the link only", async () => {
      const owner = await ready();
      const other = await ready();
      t.llm.scriptTools(
        {
          type: 'tool_calls',
          calls: [{ name: 'get_schedule', arguments: { tripId: owner.tripId } }],
        },
        {
          type: 'tool_calls',
          calls: [{ name: 'get_place_info', arguments: { placeId: 'fake-06' } }],
        },
        { type: 'text', text: 'x' },
      );
      await webhook(message(other.chatId, '?'));
      expect(toolResult(1)).toMatchObject({ ok: false, error: 'invalid_arguments' });
      expect(toolResult(2, 1)).toMatchObject({ ok: false, error: 'place_not_allowed' });
    });

    it('a trip deleted while the question is handled: trip_not_available on the tool call', async () => {
      const { chatId, auth, tripId } = await ready();
      const original = agent.answer.bind(agent);
      // The bot already chose the trip; it is deleted before the agent's tool runs.
      jest.spyOn(agent, 'answer').mockImplementationOnce(async (question) => {
        await http().delete(`/trips/${tripId}`).set('Authorization', auth).expect(204);
        return original(question);
      });
      t.llm.scriptTools(
        { type: 'tool_calls', calls: [{ name: 'get_schedule', arguments: {} }] },
        { type: 'text', text: 'הטיול לא זמין.' },
      );
      await webhook(message(chatId, '?'));
      expect(toolResult(1)).toMatchObject({ ok: false, error: 'trip_not_available' });
      expect(texts(chatId)).toEqual(['הטיול לא זמין.']);
    });
  });

  describe('maps links and remembered places', () => {
    it('a Maps link from get_maps_link is sent escaped; the place id is remembered in MongoDB', async () => {
      const { chatId } = await ready();
      const url = buildMapsUrl({ placeId: 'fake-03', name: 'Fake Museum of Old Coins' });
      t.llm.scriptTools(
        {
          type: 'tool_calls',
          calls: [{ name: 'get_maps_link', arguments: { placeId: 'fake-03' } }],
        },
        { type: 'text', text: `הנה הקישור למוזיאון:\n${url}\nוגם https://example.com/x` },
      );
      await webhook(message(chatId, 'תן לי קישור למוזיאון'));
      const sent = `הנה הקישור למוזיאון:\n${url}\nוגם\n\n${AGENT_GOOGLE_SOURCE}`;
      expect(texts(chatId)).toEqual([escapeHtml(sent)]);
      expect(texts(chatId)[0]).toContain('&amp;query=');
      const doc = await connection.collection('telegram_agent_memory').findOne({ chatId });
      expect(doc?.placeIds).toEqual(['fake-03']);
      // Ids only: no name of the place is stored next to them.
      expect(JSON.stringify(doc?.placeIds)).not.toContain('Museum');
    });

    it('a nearby place is allowed in a later question through the stored ids; "החלף טיול" clears them', async () => {
      const { chatId } = await ready();
      t.llm.scriptTools(
        {
          type: 'tool_calls',
          calls: [{ name: 'search_nearby', arguments: { category: 'restaurants', maxResults: 1 } }],
        },
        { type: 'text', text: 'יש מסעדה קרובה.' },
      );
      await webhook(message(chatId, 'יש מסעדה קרובה?'));
      const found = toolResult(1).data.places[0].placeId as string;
      t.llm.reset();
      t.llm.scriptTools(
        { type: 'tool_calls', calls: [{ name: 'get_maps_link', arguments: { placeId: found } }] },
        { type: 'text', text: 'הנה.' },
      );
      await webhook(message(chatId, 'ותן לי גם קישור אליה'));
      expect(toolResult(1)).toMatchObject({ ok: true });
      expect(t.llm.toolRequests[0].system).toContain(found);
      await webhook(message(chatId, 'החלף טיול'));
      expect(await connection.collection('telegram_agent_memory').findOne({ chatId })).toBeNull();
    });
  });

  describe('a question that waits for the trip choice', () => {
    /** A linked user with two trips and no choice yet. */
    const twoTrips = async () => {
      const user = await newUser();
      const first = await newTrip(user.auth);
      await newTrip(user.auth, { startDate: '2027-03-01', endDate: '2027-03-02' });
      const chatId = await link(user.auth);
      t.telegram.reset();
      t.llm.reset();
      return { ...user, first, chatId };
    };

    afterEach(() => {
      bot.now = () => NOW;
    });

    it('is answered for the chosen trip right after the choice', async () => {
      const { chatId, first } = await twoTrips();
      await webhook(message(chatId, 'מה יש לי מחר?'));
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
      expect(t.llm.toolRequests).toHaveLength(0);
      t.llm.scriptTools({ type: 'text', text: 'מחר יום חופשי.' });
      await webhook(callback(chatId, `t:${first}`));
      expect(t.llm.toolRequests[0].messages).toEqual([{ role: 'user', content: 'מה יש לי מחר?' }]);
      expect(t.llm.toolRequests[0].system).toContain('Dates: 2026-12-01 to 2026-12-03');
      expect(texts(chatId).at(-1)).toBe('מחר יום חופשי.');
      // Asked once only.
      await webhook(callback(chatId, `t:${first}`));
      expect(t.llm.toolRequests).toHaveLength(1);
    });

    it('an expired question is ignored (the choice only confirms)', async () => {
      const { chatId, first } = await twoTrips();
      await webhook(message(chatId, 'מה יש לי מחר?'));
      bot.now = () => new Date(NOW.getTime() + PENDING_TTL_MS + 1000);
      await webhook(callback(chatId, `t:${first}`));
      expect(t.llm.toolRequests).toHaveLength(0);
      expect(texts(chatId)).toEqual([TEXTS.chooseTrip]);
    });

    it('another chat cannot pick it up', async () => {
      const a = await twoTrips();
      const b = await twoTrips();
      await webhook(message(a.chatId, 'שאלה של א'));
      t.llm.reset();
      await webhook(callback(b.chatId, `t:${b.first}`));
      expect(t.llm.toolRequests).toHaveLength(0);
      // Nor with A's trip id: it is not B's trip.
      await webhook(callback(b.chatId, `t:${a.first}`));
      expect(t.llm.toolRequests).toHaveLength(0);
    });

    it('a newer message or "ניתוק" drops it', async () => {
      const { chatId, first } = await twoTrips();
      await webhook(message(chatId, 'שאלה ראשונה'));
      await webhook(message(chatId, 'שאלה שנייה'));
      t.llm.scriptTools({ type: 'text', text: 'תשובה' });
      await webhook(callback(chatId, `t:${first}`));
      expect(t.llm.toolRequests[0].messages).toEqual([{ role: 'user', content: 'שאלה שנייה' }]);

      const other = await twoTrips();
      await webhook(message(other.chatId, 'שאלה'));
      await webhook(message(other.chatId, 'ניתוק'));
      await link(other.auth, other.chatId);
      t.llm.reset();
      await webhook(callback(other.chatId, `t:${other.first}`));
      expect(t.llm.toolRequests).toHaveLength(0);
    });
  });

  describe('memory and counters in MongoDB', () => {
    it('stores only the user text and the final answer, capped at 6, with a 30-minute TTL index', async () => {
      const { chatId } = await ready();
      for (let i = 1; i <= 4; i += 1) {
        t.llm.scriptTools(
          { type: 'tool_calls', calls: [{ name: 'get_schedule', arguments: { dayIndex: 0 } }] },
          { type: 'text', text: `תשובה ${i}` },
        );
        await webhook(message(chatId, `שאלה ${i}`));
      }
      const doc = await connection.collection('telegram_agent_memory').findOne({ chatId });
      expect(Object.keys(doc ?? {}).sort()).toEqual([
        '_id',
        'chatId',
        'expiresAt',
        'messages',
        'placeIds',
        'tripId',
        'userId',
      ]);
      expect(doc?.messages).toHaveLength(MEMORY_MAX_MESSAGES);
      expect(doc?.messages.map((m: { role: string }) => m.role)).toEqual([
        'user',
        'assistant',
        'user',
        'assistant',
        'user',
        'assistant',
      ]);
      // No tool payloads: the schedule's place ids and names are not in it.
      expect(JSON.stringify(doc?.messages)).not.toContain('fake-03');
      expect(JSON.stringify(doc?.messages)).not.toContain('placeId');
      const indexes = await connection.collection('telegram_agent_memory').indexes();
      expect(indexes.find((i) => i.key.expiresAt === 1)?.expireAfterSeconds).toBe(0);
      expect((doc?.expiresAt as Date).getTime() - Date.now()).toBeGreaterThan(29 * 60 * 1000);
    });

    it('"החלף טיול", choosing a trip and "ניתוק" reset the memory', async () => {
      const { chatId, auth, id } = await ready();
      const store = t.app.get(AgentMemoryStore);
      const tripId = (
        await connection.collection('trips').findOne({ userId: new Types.ObjectId(id) })
      )?._id.toString() as string;
      const say = async () => {
        t.llm.scriptTools({ type: 'text', text: 'ok' });
        await webhook(message(chatId, 'שאלה'));
        expect((await store.load(chatId, id, tripId)).messages).toHaveLength(2);
      };
      await say();
      await webhook(message(chatId, 'החלף טיול'));
      expect((await store.load(chatId, id, tripId)).messages).toEqual([]);
      // Two trips: choose one, ask, then choosing (even the same trip) starts over.
      await newTrip(auth, { startDate: '2027-01-01', endDate: '2027-01-02' });
      await webhook(callback(chatId, `t:${tripId}`));
      await say();
      await webhook(callback(chatId, `t:${tripId}`));
      expect((await store.load(chatId, id, tripId)).messages).toEqual([]);
      await say();
      await webhook(message(chatId, 'ניתוק'));
      expect(await connection.collection('telegram_agent_memory').findOne({ chatId })).toBeNull();
    });

    it(`counts ${USER_DAILY_MESSAGES} questions a day per user in MongoDB (Jerusalem day), then says so`, async () => {
      const { chatId, id } = await ready();
      await connection.collection('telegram_agent_usage').insertOne({
        userId: new Types.ObjectId(id),
        day: '2026-12-02',
        count: USER_DAILY_MESSAGES - 1,
        expiresAt: new Date(Date.now() + 86_400_000),
      });
      t.llm.scriptTools({ type: 'text', text: 'אחרונה' });
      await webhook(message(chatId, 'שאלה'));
      await webhook(message(chatId, 'עוד שאלה'));
      expect(texts(chatId)).toEqual(['אחרונה', TEXTS.agentUserLimit]);
      expect(t.llm.toolRequests).toHaveLength(1);
      const doc = await connection
        .collection('telegram_agent_usage')
        .findOne({ userId: new Types.ObjectId(id) });
      expect(doc?.count).toBe(USER_DAILY_MESSAGES);
      // A fresh store (as after a restart) reads the same counter.
      expect(await t.app.get(AgentUsageStore).consume(id, '2026-12-02', USER_DAILY_MESSAGES)).toBe(
        false,
      );
      expect(await t.app.get(AgentUsageStore).consume(id, '2026-12-03', USER_DAILY_MESSAGES)).toBe(
        true,
      );
      const indexes = await connection.collection('telegram_agent_usage').indexes();
      expect(indexes.find((i) => i.key.expiresAt === 1)?.expireAfterSeconds).toBe(0);
      expect(indexes.find((i) => i.key.userId === 1 && i.key.day === 1)?.unique).toBe(true);
    });

    it('the default fake model answers through get_schedule (no Google content stored anywhere)', async () => {
      const { chatId } = await ready();
      await webhook(message(chatId, 'מה יש לי היום?'));
      expect(texts(chatId)).toEqual([`${FAKE_AGENT_TEXT}\n\n${AGENT_GOOGLE_SOURCE}`]);
      const doc = await connection.collection('telegram_agent_memory').findOne({ chatId });
      expect(JSON.stringify(doc)).not.toContain('Fake Museum');
    });
  });

  it('logs no question, answer or token', () => {
    const all = logs.join('\n');
    expect(all).not.toContain(BOT_TOKEN);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain('מה יש לי מחר');
    expect(all).not.toContain('תשובה 1');
  });
});
