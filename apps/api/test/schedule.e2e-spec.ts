import { JwtService } from '@nestjs/jwt';
import { getConnectionToken } from '@nestjs/mongoose';
import { Connection, Types } from 'mongoose';
import request from 'supertest';
import { FAKE_CENTER } from '../src/places/fake-places.provider';
import { PlaceLookupSource } from '../src/places/place-lookup.source';
import type { Place } from '../src/places/place.types';
import { UsersService } from '../src/users/users.service';
import { createTestApp, TestApp } from './utils/test-app';

/** The trip schedule through the API (fake places, no network). */
describe('Trip schedule (e2e)', () => {
  let t: TestApp;
  let connection: Connection;
  let userCount = 0;
  const http = () => request(t.app.getHttpServer());

  const newUser = async () => {
    userCount += 1;
    const user = await t.app.get(UsersService).create(`s${userCount}@example.com`, 'not-a-hash');
    return `Bearer ${await t.app.get(JwtService).signAsync({ sub: user.id as string, email: user.email })}`;
  };
  /** A 3-day trip (Dec 1-3). */
  const newTrip = async (auth: string, endDate = '2026-12-03') => {
    const res = await http()
      .post('/trips')
      .set('Authorization', auth)
      .send({
        destinationCity: 'Rome',
        destinationCountry: 'Italy',
        hotelName: 'Test Hotel',
        lat: FAKE_CENTER.lat,
        lng: FAKE_CENTER.lng,
        startDate: '2026-12-01',
        endDate,
        purposes: ['culture'],
        interests: ['museums', 'restaurants', 'coffee_and_cafes'],
      })
      .expect(201);
    return res.body._id as string;
  };
  const getSchedule = (auth: string, tripId: string) =>
    http().get(`/trips/${tripId}/schedule`).set('Authorization', auth);
  const save = (auth: string, tripId: string, body: object) =>
    http().put(`/trips/${tripId}/schedule`).set('Authorization', auth).send(body);
  const item = (placeId: string, dayIndex = 0, order = 0, extra: Record<string, unknown> = {}) => ({
    placeId,
    dayIndex,
    order,
    ...extra,
  });

  const block = (
    blockType: string,
    dayIndex = 0,
    order = 0,
    extra: Record<string, unknown> = {},
  ) => ({ kind: 'block', blockType, dayIndex, order, ...extra });

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
  });

  afterAll(async () => {
    await t?.close();
  });

  it('starts empty (version 0) with the trip day count', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const res = await getSchedule(auth, tripId).expect(200);
    expect(res.body).toEqual({ version: 0, days: 3, items: [], unresolved: [], droppedCount: 0 });
  });

  it('saves (version 1, then 2), normalizes order per day and keeps item ids', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const first = await save(auth, tripId, {
      version: 0,
      items: [
        item('fake-03', 0, 7),
        item('fake-01', 0, 2, { time: '09:30' }),
        item('fake-02', 1, 5),
      ],
    }).expect(200);
    expect(first.body.version).toBe(1);
    expect(
      first.body.items.map((i: { placeId: string; order: number }) => [i.placeId, i.order]),
    ).toEqual([
      ['fake-01', 0],
      ['fake-03', 1],
      ['fake-02', 0],
    ]);
    const ids = first.body.items.map((i: { itemId: string }) => i.itemId);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const second = await save(auth, tripId, {
      version: 1,
      items: first.body.items.map(
        ({ itemId, placeId, dayIndex, order }: Record<string, unknown>) => ({
          itemId,
          placeId,
          dayIndex,
          order,
        }),
      ),
    }).expect(200);
    expect(second.body.version).toBe(2);
    expect(second.body.items.map((i: { itemId: string }) => i.itemId)).toEqual(ids);
  });

  it('stores only place ids and the user own data (no Google content)', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    await save(auth, tripId, {
      version: 0,
      items: [
        item('fake-01', 0, 0, { time: '10:00', note: 'לקנות כרטיסים' }),
        item('fake-02', 1, 0),
        block('AIRPORT_ARRIVAL', 0, 1, { time: '08:00' }),
        block('CUSTOM', 1, 1, { title: 'ארוחה משפחתית', note: 'אצל דודה' }),
      ],
    }).expect(200);

    const doc = await connection
      .collection('trip_schedules')
      .findOne({ tripId: new Types.ObjectId(tripId) });
    const topLevel = ['_id', '__v', 'tripId', 'ownerId', 'version', 'items', 'updatedAt'];
    for (const key of Object.keys(doc!)) expect(topLevel).toContain(key);
    const allowed = [
      'itemId',
      'kind',
      'placeId',
      'blockType',
      'title',
      'dayIndex',
      'order',
      'time',
      'note',
    ];
    for (const stored of doc!.items) {
      for (const key of Object.keys(stored)) expect(allowed).toContain(key);
    }
    expect(doc!.items.map((i: Record<string, unknown>) => i.kind)).toEqual([
      'place',
      'block',
      'place',
      'block',
    ]);
    // Blocks hold only the user's own data.
    expect(doc!.items[1]).toEqual({
      itemId: expect.any(String),
      kind: 'block',
      blockType: 'AIRPORT_ARRIVAL',
      dayIndex: 0,
      order: 1,
      time: '08:00',
    });
    expect(JSON.stringify(doc)).not.toMatch(/Fake|name|lat|lng|address|rating|category/);
  });

  it('returns place data from the server memory, and unresolved ids otherwise', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const list = await http().get(`/trips/${tripId}/places`).set('Authorization', auth).expect(200);
    const shown = (list.body.places as Place[])[0].id;
    await save(auth, tripId, {
      version: 0,
      items: [item(shown), item('ChIJnot-in-memory', 0, 1)],
    }).expect(200);
    const res = await getSchedule(auth, tripId).expect(200);
    expect(res.body.items[0].place).toMatchObject({ id: shown, name: expect.any(String) });
    expect(res.body.items[1].place).toBeUndefined();
    expect(res.body.unresolved).toEqual(['ChIJnot-in-memory']);
  });

  it('cleans notes (control characters), and rejects every invalid field', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    const ok = await save(auth, tripId, {
      version: 0,
      items: [item('fake-01', 0, 0, { note: '  שורה\u0000א\nשורה ב\u0007  ' })],
    }).expect(200);
    expect(ok.body.items[0].note).toBe('שורה א שורה ב');

    const bad = [
      { version: 1, items: [item('bad id!')] },
      { version: 1, items: [item('fake-01', -1)] },
      { version: 1, items: [item('fake-01', 0.5)] },
      { version: 1, items: [item('fake-01', 0, -1)] },
      { version: 1, items: [item('fake-01', 0, 0, { time: '25:00' })] },
      { version: 1, items: [item('fake-01', 0, 0, { time: '9:00' })] },
      { version: 1, items: [item('fake-01', 0, 0, { note: 'x'.repeat(201) })] },
      { version: 1, items: [item('fake-01', 0, 0, { itemId: 'not-a-uuid' })] },
      { version: 1, items: [item('fake-01', 0, 0, { name: 'Injected name' })] },
      { version: 1, items: [], extra: true },
      { version: 'one', items: [] },
      { items: [] },
    ];
    for (const body of bad) await save(auth, tripId, body).expect(400);
  });

  it('enforces limits: 15 per day, 60 per trip, a place once, days within the trip', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth, '2026-12-05'); // 5 days
    const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `place-${from + i}`);

    const sixteen = ids(16).map((id, i) => item(id, 0, i));
    expect(
      (await save(auth, tripId, { version: 0, items: sixteen }).expect(400)).body.message,
    ).toMatch(/15/);

    const sixtyOne = ids(61).map((id, i) => item(id, i % 5, i));
    await save(auth, tripId, { version: 0, items: sixtyOne }).expect(400);

    const dup = [item('fake-01', 0, 0), item('fake-01', 1, 0)];
    expect((await save(auth, tripId, { version: 0, items: dup }).expect(400)).body.message).toMatch(
      /once/,
    );

    await save(auth, tripId, { version: 0, items: [item('fake-01', 5)] }).expect(400);
    await save(auth, tripId, {
      version: 0,
      items: ids(60).map((id, i) => item(id, i % 5, i)),
    }).expect(200);
  });

  it('answers 409 with the current schedule on a stale version', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    await save(auth, tripId, { version: 0, items: [item('fake-01')] }).expect(200);
    const res = await save(auth, tripId, { version: 0, items: [item('fake-02')] }).expect(409);
    expect(res.body.schedule).toMatchObject({
      version: 1,
      items: [expect.objectContaining({ placeId: 'fake-01' })],
    });
  });

  it('hides (and counts) items on days that left the trip; the next save removes them', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    await save(auth, tripId, {
      version: 0,
      items: [item('fake-01', 0), item('fake-02', 2)],
    }).expect(200);
    await http()
      .patch(`/trips/${tripId}`)
      .set('Authorization', auth)
      .send({ endDate: '2026-12-02' })
      .expect(200);

    const res = await getSchedule(auth, tripId).expect(200);
    expect(res.body).toMatchObject({ days: 2, droppedCount: 1 });
    expect(res.body.items.map((i: { placeId: string }) => i.placeId)).toEqual(['fake-01']);

    await save(auth, tripId, { version: 1, items: [item('fake-01', 0)] }).expect(200);
    const after = await getSchedule(auth, tripId).expect(200);
    expect(after.body.droppedCount).toBe(0);
  });

  describe('POST /trips/:id/places/resolve', () => {
    const resolve = (auth: string, tripId: string, placeIds: unknown[]) =>
      http().post(`/trips/${tripId}/places/resolve`).set('Authorization', auth).send({ placeIds });

    it('resolves only ids in the schedule; closed places come back unavailable', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      await save(auth, tripId, {
        version: 0,
        items: [item('fake-01'), item('fake-closed-1', 0, 1), item('ChIJunknown', 0, 2)],
      }).expect(200);
      const res = await resolve(auth, tripId, [
        'fake-01',
        'fake-closed-1',
        'ChIJunknown',
        'fake-02',
      ]).expect(200);
      expect(res.body.results).toEqual([
        {
          placeId: 'fake-01',
          place: expect.objectContaining({ id: 'fake-01', name: 'Fake Coffee Corner' }),
        },
        { placeId: 'fake-closed-1', unavailable: true },
        { placeId: 'ChIJunknown', unavailable: true },
      ]);
      // Now in the server memory: the schedule returns its place data.
      const schedule = await getSchedule(auth, tripId).expect(200);
      expect(schedule.body.items[0].place).toMatchObject({ id: 'fake-01' });
    });

    it('validates the body (1 to 10 valid ids)', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      await resolve(auth, tripId, []).expect(400);
      await resolve(
        auth,
        tripId,
        Array.from({ length: 11 }, (_, i) => `fake-${i}`),
      ).expect(400);
      await resolve(auth, tripId, ['bad id!']).expect(400);
    });
  });

  it("is 404 for someone else's trip and 401 without a token", async () => {
    const owner = await newUser();
    const other = await newUser();
    const tripId = await newTrip(owner);
    await getSchedule(other, tripId).expect(404);
    await save(other, tripId, { version: 0, items: [] }).expect(404);
    await http()
      .post(`/trips/${tripId}/places/resolve`)
      .set('Authorization', other)
      .send({ placeIds: ['fake-01'] })
      .expect(404);
    await http().get(`/trips/${tripId}/schedule`).expect(401);
    await http().put(`/trips/${tripId}/schedule`).send({ version: 0, items: [] }).expect(401);
  });

  it('deleting the trip deletes its schedule', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    await save(auth, tripId, { version: 0, items: [item('fake-01')] }).expect(200);
    await http().delete(`/trips/${tripId}`).set('Authorization', auth).expect(204);
    expect(
      await connection
        .collection('trip_schedules')
        .countDocuments({ tripId: new Types.ObjectId(tripId) }),
    ).toBe(0);
  });

  it('limits saves to 60 a minute per user (429 after)', async () => {
    const auth = await newUser();
    const tripId = await newTrip(auth);
    for (let version = 0; version < 60; version += 1) {
      await save(auth, tripId, { version, items: [] }).expect(200);
    }
    await save(auth, tripId, { version: 60, items: [] }).expect(429);
  });

  describe('blocks (arrival, rest, nap, custom)', () => {
    it('saves every block type, several times, and returns them with no place', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      const res = await save(auth, tripId, {
        version: 0,
        items: [
          block('AIRPORT_ARRIVAL', 0, 0, { time: '07:30' }),
          item('fake-01', 0, 1),
          block('REST', 0, 2),
          block('REST', 0, 3, { note: 'במלון' }),
          block('NAP', 1, 0),
          block('NAP', 2, 0),
          block('CUSTOM', 1, 1, { title: '  ארוחת\u0000ערב   עם  חברים ' }),
        ],
      }).expect(200);
      const items = res.body.items;
      expect(items.map((i: Record<string, unknown>) => i.blockType ?? i.placeId)).toEqual([
        'AIRPORT_ARRIVAL',
        'fake-01',
        'REST',
        'REST',
        'NAP',
        'CUSTOM',
        'NAP',
      ]);
      expect(items[0]).toEqual({
        itemId: expect.any(String),
        kind: 'block',
        blockType: 'AIRPORT_ARRIVAL',
        dayIndex: 0,
        order: 0,
        time: '07:30',
      });
      expect(items[1].kind).toBe('place');
      expect(items[3].note).toBe('במלון');
      expect(items[5].title).toBe('ארוחת ערב עם חברים');
      for (const i of items.filter((x: Record<string, unknown>) => x.kind === 'block')) {
        expect(i.place).toBeUndefined();
        expect(i.placeId).toBeUndefined();
      }
      expect(res.body.unresolved).toEqual(['fake-01']);
      const again = await getSchedule(auth, tripId).expect(200);
      expect(again.body.items).toEqual(items);
    });

    it('rejects invalid blocks and places with a clear 400', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      const bad: [object, RegExp][] = [
        [block('CUSTOM'), /title is required/],
        [block('CUSTOM', 0, 0, { title: ' \u0000  ' }), /title is required/],
        [block('CUSTOM', 0, 0, { title: 'א'.repeat(41) }), /at most 40/],
        [block('REST', 0, 0, { title: 'מנוחה' }), /only for a CUSTOM block/],
        [block('NAP', 0, 0, { placeId: 'fake-01' }), /cannot have a placeId/],
        [{ kind: 'block', dayIndex: 0, order: 0 }, /blockType is required/],
        [block('LUNCH'), /blockType must be one of/],
        [block('REST', 0, 0, { color: 'red' }), /should not exist/],
        [{ kind: 'place', dayIndex: 0, order: 0 }, /placeId is required/],
        [{ dayIndex: 0, order: 0 }, /placeId is required/],
        [item('fake-01', 0, 0, { blockType: 'REST' }), /allowed only for a block/],
        [item('fake-01', 0, 0, { kind: 'hotel' }), /kind must be/],
      ];
      for (const [input, message] of bad) {
        const res = await save(auth, tripId, { version: 0, items: [input] }).expect(400);
        expect(JSON.stringify(res.body.message)).toMatch(message);
      }
      expect(
        (
          await save(auth, tripId, {
            version: 0,
            items: [block('CUSTOM', 0, 0, { title: 'א'.repeat(40) })],
          }).expect(200)
        ).body.items[0].title,
      ).toHaveLength(40);
    });

    it('counts blocks toward the limits (15 per day, 60 per trip)', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth, '2026-12-31');
      const fullDay = Array.from({ length: 15 }, (_, i) => block('REST', 0, i));
      await save(auth, tripId, { version: 0, items: fullDay }).expect(200);
      const tooMany = await save(auth, tripId, {
        version: 1,
        items: [...fullDay, item('fake-01', 0, 15)],
      }).expect(400);
      expect(tooMany.body.message).toMatch(/At most 15 items per day/);
      const sixtyOne = Array.from({ length: 61 }, (_, i) => block('NAP', Math.floor(i / 5), i % 5));
      await save(auth, tripId, { version: 1, items: sixtyOne }).expect(400);
    });

    it('keeps version conflicts working with blocks', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      await save(auth, tripId, { version: 0, items: [block('NAP')] }).expect(200);
      const res = await save(auth, tripId, { version: 0, items: [block('REST')] }).expect(409);
      expect(res.body.schedule.items).toEqual([
        expect.objectContaining({ kind: 'block', blockType: 'NAP' }),
      ]);
    });

    it('loads items saved before blocks existed (no kind) as places, and saves them back', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      await connection.collection('trip_schedules').insertOne({
        tripId: new Types.ObjectId(tripId),
        ownerId: new Types.ObjectId(),
        version: 4,
        items: [
          {
            itemId: '11111111-1111-4111-8111-111111111111',
            placeId: 'fake-01',
            dayIndex: 0,
            order: 0,
            note: 'old',
          },
          {
            itemId: '22222222-2222-4222-8222-222222222222',
            placeId: 'fake-02',
            dayIndex: 1,
            order: 0,
          },
        ],
        updatedAt: new Date(),
      });
      const res = await getSchedule(auth, tripId).expect(200);
      expect(res.body.version).toBe(4);
      expect(res.body.items).toEqual([
        {
          itemId: '11111111-1111-4111-8111-111111111111',
          kind: 'place',
          placeId: 'fake-01',
          dayIndex: 0,
          order: 0,
          note: 'old',
        },
        {
          itemId: '22222222-2222-4222-8222-222222222222',
          kind: 'place',
          placeId: 'fake-02',
          dayIndex: 1,
          order: 0,
        },
      ]);
      expect(res.body.unresolved).toEqual(['fake-01', 'fake-02']);
      // The same items sent back without a kind still save as places.
      const saved = await save(auth, tripId, {
        version: 4,
        items: res.body.items.map((i: Record<string, unknown>) => {
          const rest = { ...i };
          delete rest.kind;
          return rest;
        }),
      }).expect(200);
      expect(saved.body.items.map((i: Record<string, unknown>) => i.kind)).toEqual([
        'place',
        'place',
      ]);
    });

    it('resolve and Google logic ignore blocks entirely', async () => {
      const auth = await newUser();
      const tripId = await newTrip(auth);
      const lookup = jest.spyOn(t.app.get(PlaceLookupSource), 'lookup');
      lookup.mockClear();
      await save(auth, tripId, {
        version: 0,
        items: [
          block('AIRPORT_ARRIVAL'),
          item('fake-02', 0, 1),
          block('CUSTOM', 0, 2, { title: 'x' }),
        ],
      }).expect(200);
      const schedule = await getSchedule(auth, tripId).expect(200);
      expect(schedule.body.unresolved).toEqual(['fake-02']);
      const res = await http()
        .post(`/trips/${tripId}/places/resolve`)
        .set('Authorization', auth)
        .send({ placeIds: ['fake-02'] })
        .expect(200);
      expect(res.body.results).toEqual([
        { placeId: 'fake-02', place: expect.objectContaining({ id: 'fake-02' }) },
      ]);
      expect(lookup.mock.calls.map(([id]) => id)).toEqual(['fake-02']);
      lookup.mockRestore();
    });
  });
});
