import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createThumbnailCache,
  THUMBNAIL_TTL_MS,
  thumbnailCredit,
  type ThumbnailResponse,
} from '../src/utils/place-thumbnails.ts';

const PHOTO: ThumbnailResponse = {
  available: true,
  source: 'google',
  url: 'https://lh3.googleusercontent.com/x',
  attributions: [{ displayName: 'A. Author' }],
};

function setup(answers: (ThumbnailResponse | Error)[]) {
  const calls: string[] = [];
  let time = 1_000;
  const cache = createThumbnailCache(
    async (_token, tripId, placeId) => {
      calls.push(`${tripId}|${placeId}`);
      const next = answers.shift();
      if (!next) throw new Error('unexpected request');
      if (next instanceof Error) throw next;
      return next;
    },
    () => time,
  );
  return { cache, calls, advance: (ms: number) => (time += ms) };
}

describe('timeline thumbnails cache', () => {
  it('asks once for two rows of the same place at the same time', async () => {
    const { cache, calls } = setup([PHOTO]);
    const [a, b] = await Promise.all([cache.get('t', 't1', 'p1'), cache.get('t', 't1', 'p1')]);
    assert.equal(a?.url, PHOTO.available ? PHOTO.url : '');
    assert.equal(b, a);
    assert.deepEqual(calls, ['t1|p1']);
  });

  it('keeps a photo and "no photo" for a few minutes, then asks again', async () => {
    const { cache, calls, advance } = setup([PHOTO, { available: false, reason: 'NONE' }, PHOTO]);
    await cache.get('t', 't1', 'p1');
    assert.equal(await cache.get('t', 't1', 'p2'), null);
    assert.equal(cache.peek('t1', 'p2'), null);
    await cache.get('t', 't1', 'p1');
    await cache.get('t', 't1', 'p2');
    assert.equal(calls.length, 2);
    advance(THUMBNAIL_TTL_MS + 1);
    assert.equal(cache.peek('t1', 'p1'), undefined);
    await cache.get('t', 't1', 'p1');
    assert.equal(calls.length, 3);
  });

  it('does not keep a limit or a failure (a later visit may work)', async () => {
    const { cache, calls } = setup([
      { available: false, reason: 'DAILY_LIMIT' },
      new Error('network'),
      PHOTO,
    ]);
    assert.equal(await cache.get('t', 't1', 'p1'), null);
    assert.equal(await cache.get('t', 't1', 'p1'), null);
    assert.ok(await cache.get('t', 't1', 'p1'));
    assert.equal(calls.length, 3);
  });

  it('stops asking for anything once the server says the feature is off', async () => {
    const { cache, calls } = setup([{ available: false, reason: 'OFF' }]);
    assert.equal(await cache.get('t', 't1', 'p1'), null);
    assert.equal(cache.isOff(), true);
    assert.equal(await cache.get('t', 't1', 'p2'), null);
    assert.equal(cache.peek('t1', 'p3'), null);
    assert.deepEqual(calls, ['t1|p1']);
  });

  it('keeps a Wikimedia photo with its author and license', async () => {
    const credit = {
      author: 'Jane Doe',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Colosseo.jpg',
    };
    const { cache } = setup([
      { available: true, source: 'wikimedia', url: 'https://upload.wikimedia.org/c.jpg', credit },
    ]);
    const thumbnail = await cache.get('t', 't1', 'p1');
    assert.deepEqual(thumbnail, {
      source: 'wikimedia',
      url: 'https://upload.wikimedia.org/c.jpg',
      credit,
    });
    assert.deepEqual(thumbnailCredit(thumbnail!), { author: 'Jane Doe', license: 'CC BY-SA 4.0' });
  });

  it('treats an answer without a source (an older server) as Google', async () => {
    const { cache } = setup([
      {
        available: true,
        url: 'https://lh3.googleusercontent.com/y',
        attributions: [{ displayName: 'B' }, { displayName: 'C' }],
      },
    ]);
    const thumbnail = await cache.get('t', 't1', 'p1');
    assert.equal(thumbnail?.source, 'google');
    assert.deepEqual(thumbnailCredit(thumbnail!), { author: 'B, C' });
  });
});
