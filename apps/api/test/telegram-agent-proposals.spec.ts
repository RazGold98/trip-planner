import { Logger } from '@nestjs/common';
import { FakeLlmProvider, type FakeToolStep } from '../src/llm/fake-llm.provider';
import { LlmService } from '../src/llm/llm.service';
import type { LlmChatMessage } from '../src/llm/llm.types';
import {
  FIXTURE_TRIP,
  FIXTURE_TRIP_ID,
  FIXTURE_USER_ID,
  FixtureAgentData,
  fixtureItemId,
  OTHER_USER_ID,
} from '../src/telegram-agent/agent-fixture';
import { InMemoryAgentMemoryStore } from '../src/telegram-agent/agent-memory';
import { AgentTools, type ToolResult } from '../src/telegram-agent/agent-tools';
import { InMemoryAgentUsageStore, LlmBotQuotaService } from '../src/telegram-agent/agent-usage';
import { appliedMemoryLine, ProposalService } from '../src/telegram-agent/proposal.service';
import {
  applyChange,
  InMemoryProposalStore,
  parseProposalCallback,
  PROPOSAL_TTL_MS,
  proposalCallbackData,
} from '../src/telegram-agent/proposals';
import { TelegramAgentService } from '../src/telegram-agent/telegram-agent.service';
import { PROPOSAL_TEXTS } from '../src/telegram/telegram-texts';
import { stubConfig } from './utils/google-test-helpers';

const CHAT = 91;
const NOW = new Date('2026-12-10T08:00:00Z');
const MUSEUM = fixtureItemId(1);
const REST = fixtureItemId(2);
const BAR = fixtureItemId(3);

function setup() {
  const config = stubConfig({ TELEGRAM_DEFAULT_TIMEZONE: 'Europe/Rome' });
  const fake = new FakeLlmProvider();
  const data = new FixtureAgentData();
  const memory = new InMemoryAgentMemoryStore();
  const proposals = new InMemoryProposalStore();
  proposals.now = () => NOW;
  memory.now = () => NOW;
  const agent = new TelegramAgentService(
    config,
    new LlmService(fake, config),
    new AgentTools(data, proposals),
    memory,
    new InMemoryAgentUsageStore(),
    new LlmBotQuotaService(config),
    proposals,
  );
  agent.now = () => NOW;
  const service = new ProposalService(proposals, data, memory);
  const ask = (text: string, userId = FIXTURE_USER_ID) =>
    agent.answer({ chatId: CHAT, userId, trip: FIXTURE_TRIP, text });
  const script = (...steps: FakeToolStep[]) => fake.scriptTools(...steps);
  const toolMessages = (n: number) =>
    fake.toolRequests[n].messages.filter(
      (m): m is Extract<LlmChatMessage, { role: 'tool' }> => m.role === 'tool',
    );
  const toolResult = (n: number, i = 0) => JSON.parse(toolMessages(n)[i].content) as ToolResult;
  /** One question that makes a proposal; returns its id. */
  const propose = async (name: string, args: Record<string, unknown>) => {
    script({ type: 'tool_calls', calls: [{ name, arguments: args }] });
    const reply = await ask('שינוי');
    expect(reply.outcome).toBe('proposal');
    return reply.proposalId as string;
  };
  return { agent, fake, data, memory, proposals, service, ask, script, toolResult, propose };
}

const call = (name: string, args: Record<string, unknown> = {}) => ({
  type: 'tool_calls' as const,
  calls: [{ name, arguments: args }],
});

beforeEach(() => {
  for (const level of ['log', 'warn', 'debug'] as const) {
    jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
  }
});
afterEach(() => jest.restoreAllMocks());

describe('propose tools', () => {
  it('propose_add: a code-built preview, a stored proposal, and no change to the schedule', async () => {
    const t = setup();
    t.script(
      call('search_nearby', { query: 'pizza', maxResults: 1 }),
      // The model's own words with the tool call are not shown.
      {
        ...call('propose_add', { placeId: 'fx-pizza', dayIndex: 0, time: '20:00' }),
        text: 'עדכנתי את הלוז!',
      },
    );
    const before = t.data.items.map((item) => ({ ...item }));
    const reply = await t.ask('תוסיף את הפיצרייה ביום הראשון ב-20:00');
    expect(reply.outcome).toBe('proposal');
    expect(reply.text).toBe(
      [
        'הצעה לשינוי בלוז:',
        '➕ להוסיף את Pizzeria Fixture ליום חמישי 10.12 בשעה 20:00',
        '',
        'מקור: Google Maps',
        '',
        'לאשר את השינוי?',
      ].join('\n'),
    );
    expect(reply.text).not.toContain('עדכנתי');
    // The loop stopped: no LLM call after the proposal.
    expect(reply.llmCalls).toBe(2);
    expect(t.data.items).toEqual(before);
    expect(t.data.saves).toEqual([]);
    const stored = await t.proposals.find(reply.proposalId as string);
    expect(stored).toMatchObject({
      operation: 'add',
      payload: { placeId: 'fx-pizza', dayIndex: 0, time: '20:00' },
      baseScheduleVersion: 1,
      status: 'pending',
      chatId: CHAT,
      userId: FIXTURE_USER_ID,
      tripId: FIXTURE_TRIP_ID,
    });
    // Ids and numbers only in the proposal: no place name.
    expect(JSON.stringify(stored)).not.toContain('Pizzeria');
    // The memory keeps the preview as the answer, and the place id.
    const memory = await t.memory.load(CHAT, FIXTURE_USER_ID, FIXTURE_TRIP_ID);
    expect(memory.messages.at(-1)).toEqual({ role: 'assistant', text: reply.text });
    expect(memory.placeIds[0]).toBe('fx-pizza');
  });

  it('propose_add with a note shows the note; at a closed hour (known hours) it warns', async () => {
    const t = setup();
    t.script({
      type: 'tool_calls',
      calls: [
        { name: 'search_nearby', arguments: { query: 'gelato' } },
        {
          name: 'propose_add',
          arguments: { placeId: 'fx-gelato', dayIndex: 1, time: '08:00', note: '  לקנות גלידה\n' },
        },
      ],
    });
    const reply = await t.ask('?');
    expect(reply.text.split('\n')).toEqual([
      'הצעה לשינוי בלוז:',
      '➕ להוסיף את Gelateria Fixture ליום שישי 11.12 בשעה 08:00',
      'הערה: לקנות גלידה',
      PROPOSAL_TEXTS.closedWarning,
      '',
      'מקור: Google Maps',
      '',
      'לאשר את השינוי?',
    ]);
    // Open at that time: no warning.
    t.fake.reset();
    t.script(call('propose_add', { placeId: 'fx-gelato', dayIndex: 1, time: '12:00' }));
    expect((await t.ask('?')).text).not.toContain('⚠️');
  });

  it('propose_add refuses a place already in the schedule, a place not allowed and an unverified one', async () => {
    const t = setup();
    t.script(call('propose_add', { placeId: 'fx-museum', dayIndex: 2 }), {
      type: 'text',
      text: 'x',
    });
    await t.ask('?');
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'place_already_in_schedule' });

    t.fake.reset();
    t.script(call('propose_add', { placeId: 'fx-pizza', dayIndex: 0 }), {
      type: 'text',
      text: 'x',
    });
    await t.ask('?');
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'place_not_allowed' });

    t.fake.reset();
    jest.spyOn(t.data, 'places').mockResolvedValue(new Map());
    t.script(call('propose_add', { placeId: 'fx-cafe', dayIndex: 0 }), { type: 'text', text: 'x' });
    await t.ask('?');
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'place_not_verified' });
    expect(t.proposals.proposals.size).toBe(0);
  });

  it.each([
    ['propose_add', { placeId: 'fx-pizza', dayIndex: 0, extra: 1 }],
    ['propose_add', { placeId: 'fx-pizza', dayIndex: 0, time: '25:00' }],
    ['propose_add', { placeId: 'fx-pizza', dayIndex: 0, note: 'א'.repeat(201) }],
    ['propose_add', { placeId: 'fx-pizza' }],
    ['propose_add', { placeId: 'fx-pizza', dayIndex: 0, tripId: FIXTURE_TRIP_ID }],
    ['propose_move', { itemId: 'not-a-uuid', toDayIndex: 1 }],
    ['propose_move', { itemId: MUSEUM }],
    ['propose_move', { itemId: MUSEUM, toDayIndex: 1, toPosition: -1 }],
    ['propose_move', { itemId: MUSEUM, toDayIndex: 1, userId: OTHER_USER_ID }],
    ['propose_remove', {}],
    ['propose_remove', { itemId: 42 }],
  ])('%s refuses %j', async (name, args) => {
    const t = setup();
    t.script(call(name, args), { type: 'text', text: 'x' });
    await t.ask('?');
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'invalid_arguments' });
  });

  it('a day outside the trip and an unknown item are refused', async () => {
    const t = setup();
    t.script(
      {
        type: 'tool_calls',
        calls: [
          { name: 'propose_move', arguments: { itemId: MUSEUM, toDayIndex: 3 } },
          { name: 'propose_add', arguments: { placeId: 'fx-cafe', dayIndex: 7 } },
          { name: 'propose_remove', arguments: { itemId: fixtureItemId(77) } },
        ],
      },
      { type: 'text', text: 'x' },
    );
    await t.ask('?');
    expect([0, 1, 2].map((i) => (t.toolResult(1, i) as { error: string }).error)).toEqual([
      'day_out_of_range',
      'day_out_of_range',
      'item_not_found',
    ]);
  });

  it("another user's trip is never reached (ownership on every call)", async () => {
    const t = setup();
    t.script(call('propose_remove', { itemId: MUSEUM }), { type: 'text', text: 'x' });
    await t.ask('?', OTHER_USER_ID);
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'trip_not_available' });
  });

  it('propose_move: a place keeps its time; a block can move with a new time', async () => {
    const t = setup();
    t.script(call('propose_move', { itemId: MUSEUM, toDayIndex: 2 }));
    expect((await t.ask('?')).text.split('\n')[1]).toBe(
      '🔀 להעביר את Museo Fixture מיום חמישי 10.12 (09:30) ליום שבת 12.12 בשעה 09:30',
    );
    t.fake.reset();
    t.script(call('propose_move', { itemId: REST, toDayIndex: 1, time: '16:00' }));
    const block = await t.ask('?');
    expect(block.text).toBe(
      [
        'הצעה לשינוי בלוז:',
        '🔀 להעביר את 😴 מנוחה מיום חמישי 10.12 (13:00) ליום שישי 11.12 בשעה 16:00',
        '',
        'לאשר את השינוי?',
      ].join('\n'),
    );
  });

  it('propose_move to the same place and time changes nothing', async () => {
    const t = setup();
    t.script(call('propose_move', { itemId: MUSEUM, toDayIndex: 0 }), { type: 'text', text: 'x' });
    await t.ask('?');
    expect(t.toolResult(1)).toMatchObject({ ok: false, error: 'nothing_to_change' });
  });

  it('propose_remove preview', async () => {
    const t = setup();
    t.script(call('propose_remove', { itemId: BAR }));
    expect((await t.ask('?')).text.split('\n')[1]).toBe(
      '➖ להוריד את Bar Notturno מיום חמישי 10.12 (20:00)',
    );
  });

  it('one proposal per message: a second propose call is refused and the first is kept', async () => {
    const t = setup();
    t.script({
      type: 'tool_calls',
      calls: [
        { name: 'propose_remove', arguments: { itemId: BAR } },
        { name: 'propose_remove', arguments: { itemId: MUSEUM } },
        { name: 'get_schedule', arguments: {} },
      ],
    });
    const reply = await t.ask('?');
    expect(reply.tools.map((r) => [r.name, r.result.ok ? 'ok' : r.result.error])).toEqual([
      ['propose_remove', 'ok'],
      ['propose_remove', 'one_proposal_per_message'],
    ]);
    expect(reply.text).toContain('Bar Notturno');
    expect([...t.proposals.proposals.values()].map((p) => p.status)).toEqual(['pending']);
  });

  it('a new proposal cancels the previous pending one of the chat', async () => {
    const t = setup();
    const first = await t.propose('propose_remove', { itemId: BAR });
    const second = await t.propose('propose_remove', { itemId: MUSEUM });
    expect((await t.proposals.find(first))?.status).toBe('cancelled');
    expect((await t.proposals.find(second))?.status).toBe('pending');
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, first, 'ok')).outcome).toBe('stale');
  });

  it('the preview never holds model text for the item: a forged name in the note stays a note', async () => {
    const t = setup();
    t.script(
      call('search_nearby', { query: 'pizza' }),
      call('propose_add', { placeId: 'fx-pizza', dayIndex: 0, note: 'Museo Fixture' }),
    );
    const reply = await t.ask('?');
    expect(reply.text.split('\n')[1]).toBe('➕ להוסיף את Pizzeria Fixture ליום חמישי 10.12');
    expect(reply.text.split('\n')[2]).toBe('הערה: Museo Fixture');
  });
});

describe('approve and cancel', () => {
  it('approve applies once: the schedule changes, the version goes up, memory gets an ids-only line', async () => {
    const t = setup();
    const id = await t.propose('propose_move', { itemId: MUSEUM, toDayIndex: 2, time: '10:00' });
    const result = await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok');
    expect(result).toEqual({
      outcome: 'applied',
      text: 'עודכן ✓ הועבר: Museo Fixture, ליום שבת 12.12 בשעה 10:00',
    });
    expect(t.data.version).toBe(2);
    expect(t.data.saves).toHaveLength(1);
    expect(t.data.items.find((i) => i.itemId === MUSEUM)).toMatchObject({
      dayIndex: 2,
      time: '10:00',
    });
    // Day 2: the café at 08:00, then the museum at 10:00, then the nap at 15:00.
    expect(t.data.items.filter((i) => i.dayIndex === 2).map((i) => [i.itemId, i.order])).toEqual([
      [fixtureItemId(7), 0],
      [MUSEUM, 1],
      [fixtureItemId(8), 2],
    ]);
    expect((await t.proposals.find(id))?.status).toBe('applied');
    const memory = await t.memory.load(CHAT, FIXTURE_USER_ID, FIXTURE_TRIP_ID);
    expect(memory.messages.at(-1)?.text).toBe(
      `(עדכון שאושר: הפריט ${MUSEUM} הועבר ליום 3 בשעה 10:00)`,
    );
    expect(memory.placeIds[0]).toBe('fx-museum');

    // A second tap: already handled.
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'stale',
      text: PROPOSAL_TEXTS.stale,
    });
    expect(t.data.saves).toHaveLength(1);
  });

  it('concurrent taps apply only once', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    const results = await Promise.all(
      [1, 2, 3].map(() => t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')),
    );
    expect(results.map((r) => r.outcome).sort()).toEqual(['applied', 'stale', 'stale']);
    expect(t.data.saves).toHaveLength(1);
    expect(t.data.items.some((i) => i.itemId === BAR)).toBe(false);
  });

  it('add goes in by time and keeps the note', async () => {
    const t = setup();
    t.script(
      call('search_nearby', { query: 'pizza' }),
      call('propose_add', { placeId: 'fx-pizza', dayIndex: 0, time: '12:00', note: 'צהריים' }),
    );
    const id = (await t.ask('?')).proposalId as string;
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).text).toBe(
      'עודכן ✓ נוסף ללוז: Pizzeria Fixture, יום חמישי 10.12 בשעה 12:00',
    );
    expect(
      t.data.items.filter((i) => i.dayIndex === 0).map((i) => i.placeId ?? i.blockType),
    ).toEqual(['fx-museum', 'fx-pizza', 'REST', 'fx-bar']);
    expect(t.data.items.find((i) => i.placeId === 'fx-pizza')).toMatchObject({
      note: 'צהריים',
      time: '12:00',
    });
  });

  it('a changed schedule (version) is never applied: expired, and the user is told', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    t.data.version = 2; // saved elsewhere (the website) in the meantime
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'changed',
      text: PROPOSAL_TEXTS.changed,
    });
    expect(t.data.saves).toEqual([]);
    expect((await t.proposals.find(id))?.status).toBe('expired');
  });

  it('a 409 from the schedule service is handled the same way; an invalid save fails calmly', async () => {
    const t = setup();
    let id = await t.propose('propose_remove', { itemId: BAR });
    t.data.saveResult = 'conflict';
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('changed');
    id = await t.propose('propose_remove', { itemId: BAR });
    t.data.saveResult = 'invalid';
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'failed',
      text: PROPOSAL_TEXTS.failed,
    });
    id = await t.propose('propose_remove', { itemId: BAR });
    jest.spyOn(t.data, 'saveSchedule').mockRejectedValueOnce(new Error('db down'));
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('failed');
    expect((await t.proposals.find(id))?.status).toBe('failed');
  });

  it('another chat or user cannot approve; the owner still can', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    expect((await t.service.answer(CHAT + 1, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('stale');
    expect((await t.service.answer(CHAT, OTHER_USER_ID, id, 'ok')).outcome).toBe('stale');
    expect((await t.service.answer(CHAT, OTHER_USER_ID, id, 'no')).outcome).toBe('stale');
    expect(t.data.saves).toEqual([]);
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('applied');
  });

  it('cancel: nothing changes, the proposal cannot be approved later', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'no')).toEqual({
      outcome: 'cancelled',
      text: PROPOSAL_TEXTS.cancelled,
    });
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('stale');
    expect(t.data.saves).toEqual([]);
  });

  it('after 15 minutes a proposal is expired', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    t.proposals.now = () => new Date(NOW.getTime() + PROPOSAL_TTL_MS + 1);
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('stale');
    expect(t.data.saves).toEqual([]);
  });

  it('a reset of the conversation cancels the pending proposal', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    await t.agent.reset(CHAT);
    expect((await t.proposals.find(id))?.status).toBe('cancelled');
  });

  it('approve and cancel use no LLM call', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    const calls = t.fake.toolRequests.length;
    await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok');
    expect(t.fake.toolRequests).toHaveLength(calls);
  });
});

describe('proposal helpers', () => {
  it('ids are 16 random base64url characters; callback data stays short', async () => {
    const store = new InMemoryProposalStore();
    const ids = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const p = await store.create({
        chatId: i,
        userId: FIXTURE_USER_ID,
        tripId: FIXTURE_TRIP_ID,
        baseScheduleVersion: 0,
        operation: 'remove',
        payload: { itemId: MUSEUM },
      });
      expect(p.proposalId).toMatch(/^[A-Za-z0-9_-]{16}$/);
      ids.add(p.proposalId);
    }
    expect(ids.size).toBe(50);
    const data = proposalCallbackData('ok', [...ids][0]);
    expect(Buffer.byteLength(data)).toBeLessThanOrEqual(64);
    expect(parseProposalCallback(data)).toEqual({ answer: 'ok', proposalId: [...ids][0] });
    for (const bad of [
      'p:ok:short',
      'p:maybe:AAAAAAAAAAAAAAAA',
      'p:ok:AAAAAAAAAAAAAAAA:x',
      't:x',
    ]) {
      expect(parseProposalCallback(bad)).toBeNull();
    }
  });

  it('the stored payload keeps only the fields of its operation', async () => {
    const store = new InMemoryProposalStore();
    const p = await store.create({
      chatId: 1,
      userId: FIXTURE_USER_ID,
      tripId: FIXTURE_TRIP_ID,
      baseScheduleVersion: 0,
      operation: 'remove',
      payload: { itemId: MUSEUM, name: 'Museo' } as never,
    });
    expect(p.payload).toEqual({ itemId: MUSEUM });
  });

  it('applyChange: position, limits and errors', () => {
    const data = new FixtureAgentData();
    const moved = applyChange(
      data.items,
      { operation: 'move', payload: { itemId: BAR, toDayIndex: 0, toPosition: 0 } },
      3,
    );
    expect(moved.ok && moved.items.filter((i) => i.dayIndex === 0).map((i) => i.itemId)).toEqual([
      BAR,
      MUSEUM,
      REST,
    ]);
    const full = Array.from({ length: 15 }, (_, i) => ({
      itemId: fixtureItemId(100 + i),
      dayIndex: 1,
      order: i,
      kind: 'block' as const,
      blockType: 'REST',
    }));
    expect(
      applyChange(full, { operation: 'move', payload: { itemId: MUSEUM, toDayIndex: 1 } }, 3),
    ).toEqual({ ok: false, error: 'item_not_found' });
    expect(
      applyChange(
        [...full, data.items[0]],
        { operation: 'move', payload: { itemId: MUSEUM, toDayIndex: 1 } },
        3,
      ),
    ).toEqual({ ok: false, error: 'day_full' });
    expect(
      applyChange(full, { operation: 'add', payload: { placeId: 'x', dayIndex: 1 } }, 3),
    ).toEqual({ ok: false, error: 'day_full' });
  });

  it('the memory line has ids and numbers only', () => {
    expect(
      appliedMemoryLine({
        operation: 'add',
        payload: { placeId: 'fx-pizza', dayIndex: 0, time: '20:00', note: 'x' },
      } as never),
    ).toBe('(עדכון שאושר: נוסף המקום fx-pizza ליום 1 בשעה 20:00)');
    expect(appliedMemoryLine({ operation: 'remove', payload: { itemId: BAR } } as never)).toBe(
      `(עדכון שאושר: הפריט ${BAR} הוסר מהלוז)`,
    );
  });
});

describe('follow-up: stuck, failed, outside the trip, superseded, closed hours', () => {
  const ago = (ms: number) => new Date(NOW.getTime() - ms);

  it('a proposal stuck in "applying" (process died) is expired on the next tap', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    // The claim happened, then the process stopped: "applying" since 31 seconds.
    await t.proposals.claim(id, CHAT, FIXTURE_USER_ID, 'applying');
    const stored = t.proposals.proposals.get(id);
    if (stored) stored.updatedAt = ago(31_000);
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'stale',
      text: PROPOSAL_TEXTS.stale,
    });
    expect((await t.proposals.find(id))?.status).toBe('expired');
    expect(t.data.saves).toEqual([]);
  });

  it('"applying" for less than 30 seconds (another tap working) is left alone', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    await t.proposals.claim(id, CHAT, FIXTURE_USER_ID, 'applying');
    const stored = t.proposals.proposals.get(id);
    if (stored) stored.updatedAt = ago(10_000);
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('stale');
    expect((await t.proposals.find(id))?.status).toBe('applying');
  });

  it('another chat cannot expire a stuck proposal', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    await t.proposals.claim(id, CHAT, FIXTURE_USER_ID, 'applying');
    const stored = t.proposals.proposals.get(id);
    if (stored) stored.updatedAt = ago(60_000);
    await t.service.answer(CHAT + 1, FIXTURE_USER_ID, id, 'ok');
    expect((await t.proposals.find(id))?.status).toBe('applying');
  });

  it('any error after the claim (not a 409) ends as "failed", never "applying"', async () => {
    const t = setup();
    let id = await t.propose('propose_remove', { itemId: BAR });
    t.data.failNext = new Error('db down'); // the reload of the schedule fails
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'failed',
      text: PROPOSAL_TEXTS.failed,
    });
    expect((await t.proposals.find(id))?.status).toBe('failed');

    id = await t.propose('propose_remove', { itemId: BAR });
    t.data.saveResult = 'invalid';
    expect((await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).outcome).toBe('failed');
    expect((await t.proposals.find(id))?.status).toBe('failed');
    expect(t.data.saves).toEqual([]);
  });

  it('items after the trip’s last day: every propose tool refuses', async () => {
    const t = setup();
    t.data.items.push({
      itemId: fixtureItemId(60),
      dayIndex: 4,
      order: 0,
      kind: 'place',
      placeId: 'x-later',
    });
    for (const [name, args] of [
      ['propose_remove', { itemId: BAR }],
      ['propose_move', { itemId: MUSEUM, toDayIndex: 1 }],
      ['propose_add', { placeId: 'fx-cafe', dayIndex: 1 }],
    ] as const) {
      t.fake.reset();
      t.script(call(name, args), { type: 'text', text: 'x' });
      await t.ask('?');
      expect(t.toolResult(1)).toMatchObject({
        ok: false,
        error: 'schedule_has_items_outside_trip',
      });
    }
    expect(t.proposals.proposals.size).toBe(0);
  });

  it('items after the last day appearing before the tap: approve refuses and keeps them', async () => {
    const t = setup();
    const id = await t.propose('propose_remove', { itemId: BAR });
    t.data.items.push({
      itemId: fixtureItemId(61),
      dayIndex: 3,
      order: 0,
      kind: 'block',
      blockType: 'REST',
    });
    expect(await t.service.answer(CHAT, FIXTURE_USER_ID, id, 'ok')).toEqual({
      outcome: 'outsideTrip',
      text: PROPOSAL_TEXTS.outsideTrip,
    });
    expect(t.data.saves).toEqual([]);
    expect((await t.proposals.find(id))?.status).toBe('expired');
  });

  it('a new proposal reports the replaced preview message; a reset returns it too', async () => {
    const t = setup();
    const first = await t.propose('propose_remove', { itemId: BAR });
    await t.proposals.setMessageId(first, 555);
    t.script(call('propose_remove', { itemId: MUSEUM }));
    const second = await t.ask('?');
    expect(second.supersededMessageIds).toEqual([555]);
    await t.proposals.setMessageId(second.proposalId as string, 556);
    expect(await t.agent.reset(CHAT)).toEqual([556]);
    expect(await t.agent.reset(CHAT)).toEqual([]);
  });

  it('closed-hours warning: fetched once for an add or a move to a new day or time', async () => {
    const t = setup();
    // The museum (Tue-Sun 09:00-18:00) moved to Saturday at 19:00: closed.
    t.script(call('propose_move', { itemId: MUSEUM, toDayIndex: 2, time: '19:00' }));
    const reply = await t.ask('?');
    expect(reply.text).toContain(PROPOSAL_TEXTS.closedWarning);
    expect(t.data.googleCalls).toEqual(['details:fx-museum']);

    // At 10:00 it is open: no warning.
    t.fake.reset();
    t.script(call('propose_move', { itemId: MUSEUM, toDayIndex: 2, time: '10:00' }));
    expect((await t.ask('?')).text).not.toContain('⚠️');
  });

  it('no details lookup when the day and time stay, or for a block', async () => {
    const t = setup();
    t.script(call('propose_move', { itemId: BAR, toDayIndex: 0, toPosition: 0 }));
    expect((await t.ask('?')).outcome).toBe('proposal');
    t.fake.reset();
    t.script(call('propose_move', { itemId: REST, toDayIndex: 1, time: '16:00' }));
    expect((await t.ask('?')).outcome).toBe('proposal');
    expect(t.data.googleCalls).toEqual([]);
  });

  it('a failed details lookup gives no warning and does not block the proposal', async () => {
    const t = setup();
    jest.spyOn(t.data, 'details').mockRejectedValueOnce(new Error('google down'));
    t.script(call('propose_move', { itemId: MUSEUM, toDayIndex: 2, time: '19:00' }));
    const reply = await t.ask('?');
    expect(reply.outcome).toBe('proposal');
    expect(reply.text).not.toContain('⚠️');
  });
});
