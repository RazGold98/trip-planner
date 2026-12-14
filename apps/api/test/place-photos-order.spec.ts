import type { ConfigService } from '@nestjs/config';
import type { Model } from 'mongoose';
import type { PlaceDetailsService, ThumbnailResult } from '../src/places/place-details.service';
import type { Place } from '../src/places/place.types';
import { NONE_TTL_MS, type PlacePhoto } from '../src/place-photos/place-photo.schema';
import {
  PlacePhotoLookup,
  type PlacePhotoQuery,
  type WikimediaPlacePhoto,
} from '../src/place-photos/place-photo.types';
import {
  DEFAULT_WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY,
  LOOKUP_TIMEOUT_MS,
  MAX_CONCURRENT_LOOKUPS,
  PlacePhotosService,
} from '../src/place-photos/place-photos.service';

const PHOTO: WikimediaPlacePhoto = {
  fileTitle: 'Colosseo 2020.jpg',
  thumbUrl:
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Colosseo.jpg/250px-Colosseo.jpg',
  width: 250,
  height: 167,
  author: 'Jane Doe',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
  filePageUrl: 'https://commons.wikimedia.org/wiki/File:Colosseo_2020.jpg',
};
const WIKIMEDIA_ANSWER = {
  available: true,
  source: 'wikimedia',
  url: PHOTO.thumbUrl,
  width: 250,
  height: 167,
  credit: {
    author: 'Jane Doe',
    license: 'CC BY-SA 4.0',
    licenseUrl: PHOTO.licenseUrl,
    sourceUrl: PHOTO.filePageUrl,
  },
};
const GOOGLE_ANSWER: ThumbnailResult = {
  available: true,
  source: 'google',
  url: 'https://lh3.googleusercontent.com/x',
  attributions: [{ displayName: 'Someone' }],
};

const place = (overrides: Partial<Place> = {}): Place =>
  ({
    id: 'ChIJcolosseum',
    name: 'Colosseum',
    category: 'history_sites',
    lat: 41.8902,
    lng: 12.4922,
    distanceMeters: 900,
    source: 'google',
    verified: true,
    ...overrides,
  }) as Place;

/** place_photos in memory: findOne().lean().exec() and replaceOne().exec() only. */
function memoryModel(initial: PlacePhoto[] = []) {
  const docs = new Map(initial.map((doc) => [doc.placeId, doc]));
  const model = {
    findOne: ({ placeId }: { placeId: string }) => ({
      lean: () => ({ exec: () => Promise.resolve(docs.get(placeId) ?? null) }),
    }),
    replaceOne: ({ placeId }: { placeId: string }, doc: PlacePhoto) => ({
      exec: () => {
        docs.set(placeId, doc);
        return Promise.resolve();
      },
    }),
  } as unknown as Model<PlacePhoto>;
  return { model, docs };
}

class StubLookup extends PlacePhotoLookup {
  calls: PlacePhotoQuery[] = [];
  constructor(private readonly answer: () => Promise<WikimediaPlacePhoto | null>) {
    super();
  }
  find(query: PlacePhotoQuery) {
    this.calls.push(query);
    return this.answer();
  }
}

function setup({
  docs = [] as PlacePhoto[],
  answer = () => Promise.resolve<WikimediaPlacePhoto | null>(PHOTO),
  env = { DESTINATION_IMAGES: 'wikimedia', PLACES_PROVIDER: 'google' } as Record<string, string>,
  thumbnailsOn = true,
} = {}) {
  const { model, docs: stored } = memoryModel(docs);
  const lookup = new StubLookup(answer);
  const googleCalls: string[] = [];
  const placeDetails = {
    thumbnailsOn,
    getThumbnail: (placeId: string) => {
      googleCalls.push(placeId);
      return Promise.resolve(GOOGLE_ANSWER);
    },
  } as unknown as PlaceDetailsService;
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  const service = new PlacePhotosService(model, lookup, placeDetails, config);
  return { service, lookup, googleCalls, stored };
}

describe('timeline thumbnail order: Wikimedia first, Google as fallback', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('hit: a stored Wikimedia photo is returned with no external call', async () => {
    const { service, lookup, googleCalls } = setup({
      docs: [{ placeId: 'ChIJcolosseum', source: 'wikimedia', ...PHOTO, checkedAt: new Date() }],
    });
    await expect(service.getThumbnail(place())).resolves.toEqual(WIKIMEDIA_ANSWER);
    expect(lookup.calls).toHaveLength(0);
    expect(googleCalls).toHaveLength(0);
  });

  it('none (fresh): Google, no Wikimedia lookup', async () => {
    const { service, lookup, googleCalls } = setup({
      docs: [{ placeId: 'ChIJcolosseum', source: 'none', checkedAt: new Date() }],
    });
    await expect(service.getThumbnail(place())).resolves.toEqual(GOOGLE_ANSWER);
    expect(lookup.calls).toHaveLength(0);
    expect(googleCalls).toEqual(['ChIJcolosseum']);
  });

  it('none (older than 30 days): looked up again', async () => {
    const old = new Date(Date.now() - NONE_TTL_MS - 1000);
    const { service, lookup, stored } = setup({
      docs: [{ placeId: 'ChIJcolosseum', source: 'none', checkedAt: old }],
    });
    await expect(service.getThumbnail(place())).resolves.toEqual(WIKIMEDIA_ANSWER);
    expect(lookup.calls).toHaveLength(1);
    expect(stored.get('ChIJcolosseum')?.source).toBe('wikimedia');
  });

  it('miss with a match: looked up, stored and returned (Google data never stored)', async () => {
    const { service, lookup, googleCalls, stored } = setup();
    await expect(service.getThumbnail(place())).resolves.toEqual(WIKIMEDIA_ANSWER);
    expect(lookup.calls).toEqual([{ name: 'Colosseum', lat: 41.8902, lng: 12.4922 }]);
    expect(googleCalls).toHaveLength(0);
    const doc = stored.get('ChIJcolosseum')!;
    expect(doc).toMatchObject({ placeId: 'ChIJcolosseum', source: 'wikimedia', ...PHOTO });
    expect(Object.keys(doc).sort()).toEqual(
      ['placeId', 'source', 'checkedAt', ...Object.keys(PHOTO)].sort(),
    );
    // The second request is served from storage.
    await service.getThumbnail(place());
    expect(lookup.calls).toHaveLength(1);
  });

  it('miss without a match: "none" stored, then Google', async () => {
    const { service, googleCalls, stored } = setup({ answer: () => Promise.resolve(null) });
    await expect(service.getThumbnail(place())).resolves.toEqual(GOOGLE_ANSWER);
    expect(googleCalls).toEqual(['ChIJcolosseum']);
    expect(stored.get('ChIJcolosseum')).toEqual({
      placeId: 'ChIJcolosseum',
      source: 'none',
      checkedAt: expect.any(Date),
    });
  });

  it('timeout: Google this time, nothing stored', async () => {
    jest.useFakeTimers();
    const { service, googleCalls, stored } = setup({ answer: () => new Promise(() => {}) });
    const result = service.getThumbnail(place());
    await jest.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 10);
    await expect(result).resolves.toEqual(GOOGLE_ANSWER);
    expect(googleCalls).toEqual(['ChIJcolosseum']);
    expect(stored.size).toBe(0);
  });

  it('failure: Google, nothing stored, and Wikimedia is tried again later', async () => {
    let fail = true;
    const { service, lookup, stored } = setup({
      answer: () => (fail ? Promise.reject(new Error('502')) : Promise.resolve(PHOTO)),
    });
    await expect(service.getThumbnail(place())).resolves.toEqual(GOOGLE_ANSWER);
    expect(stored.size).toBe(0);
    // Not again at once (no hammering)...
    await expect(service.getThumbnail(place())).resolves.toEqual(GOOGLE_ANSWER);
    expect(lookup.calls).toHaveLength(1);
    // ...but after the retry delay.
    fail = false;
    const later = Date.now() + 11 * 60 * 1000;
    jest.spyOn(Date, 'now').mockReturnValue(later);
    await expect(service.getThumbnail(place())).resolves.toEqual(WIKIMEDIA_ANSWER);
    expect(lookup.calls).toHaveLength(2);
  });

  it('skipped category (restaurant, bar...): straight to Google, nothing stored', async () => {
    const { service, lookup, googleCalls, stored } = setup();
    await expect(service.getThumbnail(place({ category: 'restaurants' }))).resolves.toEqual(
      GOOGLE_ANSWER,
    );
    await service.getThumbnail(place({ id: 'ChIJbar', category: 'bars_and_cocktails' }));
    expect(lookup.calls).toHaveLength(0);
    expect(googleCalls).toEqual(['ChIJcolosseum', 'ChIJbar']);
    expect(stored.size).toBe(0);
  });

  it('Wikimedia is off unless DESTINATION_IMAGES=wikimedia and PLACES_PROVIDER=google', async () => {
    for (const env of [
      { DESTINATION_IMAGES: 'off', PLACES_PROVIDER: 'google' },
      { DESTINATION_IMAGES: 'wikimedia', PLACES_PROVIDER: 'fake' },
    ]) {
      const { service, lookup, googleCalls } = setup({ env });
      await expect(service.getThumbnail(place())).resolves.toEqual(GOOGLE_ANSWER);
      expect(lookup.calls).toHaveLength(0);
      expect(googleCalls).toHaveLength(1);
    }
  });

  it('TIMELINE_PLACE_PHOTOS off: OFF, no lookup at all', async () => {
    const { service, lookup, googleCalls } = setup({ thumbnailsOn: false });
    await expect(service.getThumbnail(place())).resolves.toEqual({
      available: false,
      reason: 'OFF',
    });
    expect(lookup.calls).toHaveLength(0);
    expect(googleCalls).toHaveLength(0);
  });

  it('a concurrent request for the same place shares one lookup', async () => {
    const { service, lookup } = setup();
    await Promise.all([service.getThumbnail(place()), service.getThumbnail(place())]);
    expect(lookup.calls).toHaveLength(1);
  });

  it('daily cap (WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY): then Google, nothing stored', async () => {
    const { service, lookup, googleCalls, stored } = setup({
      env: {
        DESTINATION_IMAGES: 'wikimedia',
        PLACES_PROVIDER: 'google',
        WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY: '1',
      },
      answer: () => Promise.resolve(null),
    });
    await service.getThumbnail(place({ id: 'ChIJa' }));
    await expect(service.getThumbnail(place({ id: 'ChIJb' }))).resolves.toEqual(GOOGLE_ANSWER);
    expect(lookup.calls).toHaveLength(1);
    expect(googleCalls).toEqual(['ChIJa', 'ChIJb']);
    expect([...stored.keys()]).toEqual(['ChIJa']);
  });

  it('the daily cap defaults to 300', () => {
    expect(setup().service.lookupsCap.limit).toBe(DEFAULT_WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY);
    expect(DEFAULT_WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY).toBe(300);
  });

  it('runs at most 2 lookups at the same time; the others wait their turn', async () => {
    let active = 0;
    let most = 0;
    const releases: (() => void)[] = [];
    const { service, lookup } = setup({
      answer: () => {
        active += 1;
        most = Math.max(most, active);
        return new Promise((resolve) =>
          releases.push(() => {
            active -= 1;
            resolve(PHOTO);
          }),
        );
      },
    });
    const results = ['ChIJ1', 'ChIJ2', 'ChIJ3', 'ChIJ4'].map((id) =>
      service.getThumbnail(place({ id })),
    );
    const flush = () => new Promise((resolve) => setImmediate(resolve));
    await flush();
    expect(lookup.calls).toHaveLength(MAX_CONCURRENT_LOOKUPS);
    while (releases.length) {
      releases.shift()!();
      await flush();
      await flush();
    }
    const answers = await Promise.all(results);
    expect(answers.every((answer) => answer.available && answer.source === 'wikimedia')).toBe(true);
    expect(lookup.calls).toHaveLength(4);
    expect(most).toBe(MAX_CONCURRENT_LOOKUPS);
  });
});
