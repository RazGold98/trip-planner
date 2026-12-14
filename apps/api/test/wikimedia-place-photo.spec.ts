import type { WikimediaApiHost, WikimediaClient } from '../src/destinations/wikimedia.client';
import {
  answerOrThrow,
  PLACE_THUMB_WIDTH,
  SEARCH_RADIUS_M,
  toPlacePhoto,
  WikimediaApiError,
  WikimediaPlacePhotoLookup,
} from '../src/place-photos/wikimedia-place-photo.lookup';

const info = (
  file: string,
  overrides: Record<string, unknown> = {},
  meta: Record<string, string> = {},
) => ({
  title: `File:${file}`,
  imageinfo: [
    {
      thumburl: `https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(file)}/250px-x.jpg`,
      thumbwidth: 250,
      thumbheight: 167,
      width: 4000,
      mime: 'image/jpeg',
      descriptionurl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}`,
      extmetadata: {
        Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Jane">Jane Doe</a>' },
        LicenseShortName: { value: meta.short ?? 'CC BY-SA 4.0' },
        License: { value: meta.id ?? 'cc-by-sa-4.0' },
        LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
      },
      ...overrides,
    },
  ],
});

type Item = {
  id: string;
  dist: number;
  labels: Record<string, string>;
  aliases?: string[];
  p18?: string;
};

/**
 * A WikimediaClient stand-in for these Wikidata items and Commons files: GeoSearch,
 * wbgetentities, wbgetclaims and Commons imageinfo, every call recorded. No network.
 */
function fakeWikimedia(items: Item[], commons: ReturnType<typeof info>[] = [], fail?: string) {
  const calls: { host: string; query: Record<string, string> }[] = [];
  const client = {
    getJson: (host: WikimediaApiHost, _path: string, query: Record<string, string> = {}) => {
      calls.push({ host, query });
      const action = host === 'commons.wikimedia.org' ? 'imageinfo' : (query.list ?? query.action);
      if (fail === action) return Promise.reject(new Error('timeout'));
      if (fail === `${action}:busy`) {
        return Promise.resolve({ error: { code: 'cirrussearch-too-busy-error', info: 'busy' } });
      }
      if (action === 'geosearch') {
        return Promise.resolve({
          query: { geosearch: items.map((item) => ({ title: item.id, dist: item.dist })) },
        });
      }
      if (action === 'wbgetentities') {
        const entities = Object.fromEntries(
          items.map((item) => [
            item.id,
            {
              labels: Object.fromEntries(
                Object.entries(item.labels).map(([lang, value]) => [lang, { value }]),
              ),
              aliases: { en: (item.aliases ?? []).map((value) => ({ value })) },
            },
          ]),
        );
        return Promise.resolve({ entities });
      }
      if (action === 'wbgetclaims') {
        const p18 = items.find((item) => item.id === query.entity)?.p18;
        return Promise.resolve({
          claims: p18 ? { P18: [{ mainsnak: { datavalue: { value: p18 } } }] } : {},
        });
      }
      return Promise.resolve({ query: { pages: commons } });
    },
  } as unknown as WikimediaClient;
  return { client, calls, actions: () => calls.map((c) => c.query.list ?? c.query.action) };
}

const ROME = { lat: 41.8902, lng: 12.4922 };

describe('Wikimedia place photo lookup', () => {
  it('picks the P18 photo of the item whose label matches, with author and license', async () => {
    const { client, calls, actions } = fakeWikimedia(
      [
        { id: 'Q1', dist: 150, labels: { en: 'Arch of Constantine' }, p18: 'Arch.jpg' },
        {
          id: 'Q10285',
          dist: 13,
          labels: { en: 'Colosseum', it: 'Colosseo' },
          p18: 'Colosseo 2020.jpg',
        },
      ],
      [info('Colosseo 2020.jpg')],
    );
    const photo = await new WikimediaPlacePhotoLookup(client).find({ name: 'Colosseum', ...ROME });
    expect(photo).toEqual({
      fileTitle: 'Colosseo 2020.jpg',
      thumbUrl: expect.stringMatching(/^https:\/\/upload\.wikimedia\.org\//),
      width: 250,
      height: 167,
      author: 'Jane Doe',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      filePageUrl: expect.stringMatching(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/),
    });
    expect(actions()).toEqual(['geosearch', 'wbgetentities', 'wbgetclaims', 'query']);
    expect(calls[0]).toMatchObject({
      host: 'www.wikidata.org',
      query: { gscoord: '41.8902|12.4922', gsradius: String(SEARCH_RADIUS_M) },
    });
    expect(calls[1].query.ids).toBe('Q10285|Q1');
    expect(calls[2].query).toMatchObject({ entity: 'Q10285', property: 'P18' });
    expect(calls[3]).toMatchObject({
      host: 'commons.wikimedia.org',
      query: { titles: 'File:Colosseo 2020.jpg', iiurlwidth: String(PLACE_THUMB_WIDTH) },
    });
  });

  it('matches a local-language label or an alias', async () => {
    const { client } = fakeWikimedia(
      [{ id: 'Q2', dist: 1, labels: { it: 'Fontana di Trevi' }, p18: 'Trevi.jpg' }],
      [info('Trevi.jpg')],
    );
    const lookup = new WikimediaPlacePhotoLookup(client);
    expect((await lookup.find({ name: 'Fontana di Trevi', ...ROME }))?.fileTitle).toBe('Trevi.jpg');
    const alias = fakeWikimedia(
      [
        {
          id: 'Q3',
          dist: 40,
          labels: { en: 'High Line' },
          aliases: ['The High Line'],
          p18: 'HL.jpg',
        },
      ],
      [info('HL.jpg')],
    );
    expect(
      (await new WikimediaPlacePhotoLookup(alias.client).find({ name: 'The High Line', ...ROME }))
        ?.fileTitle,
    ).toBe('HL.jpg');
  });

  it('has no photo without a confident name match (no image requests)', async () => {
    const { client, actions } = fakeWikimedia([
      { id: 'Q4', dist: 20, labels: { en: 'Central Park' }, p18: 'Park.jpg' },
    ]);
    expect(
      await new WikimediaPlacePhotoLookup(client).find({ name: 'Central Park Zoo', ...ROME }),
    ).toBeNull();
    expect(actions()).toEqual(['geosearch', 'wbgetentities']);
  });

  it('a restaurant or a hotel next to a landmark does not take its photo', async () => {
    const { client } = fakeWikimedia([
      { id: 'Q99309', dist: 30, labels: { en: 'Pantheon' }, p18: 'Pantheon.jpg' },
      { id: 'Q11259', dist: 60, labels: { en: 'Times Square' }, p18: 'TS.jpg' },
    ]);
    const lookup = new WikimediaPlacePhotoLookup(client);
    expect(await lookup.find({ name: 'Hotel Abruzzi', ...ROME })).toBeNull();
    expect(
      await lookup.find({ name: "Carmine's Italian Restaurant - Times Square", ...ROME }),
    ).toBeNull();
  });

  it('uses only P18, and skips logos, maps, flags, coats of arms and SVG files', async () => {
    for (const p18 of ['Museum logo.jpg', 'City Museum.svg', 'Coat of arms.png', undefined]) {
      const { client, actions } = fakeWikimedia([
        { id: 'Q5', dist: 10, labels: { en: 'City Museum' }, p18 },
      ]);
      expect(
        await new WikimediaPlacePhotoLookup(client).find({ name: 'City Museum', ...ROME }),
      ).toBeNull();
      expect(actions()).not.toContain('query');
    }
  });

  it('keeps free licenses only (no NC / ND, no unknown license)', () => {
    const one = (meta: Record<string, string>) => info('a.jpg', {}, meta).imageinfo[0];
    expect(toPlacePhoto('a.jpg', one({}))).not.toBeNull();
    expect(toPlacePhoto('a.jpg', one({ short: 'CC0', id: 'cc0' }))).not.toBeNull();
    expect(toPlacePhoto('a.jpg', one({ short: 'Public domain', id: 'pd' }))).not.toBeNull();
    expect(
      toPlacePhoto('a.jpg', one({ short: 'CC BY-NC-SA 4.0', id: 'cc-by-nc-sa-4.0' })),
    ).toBeNull();
    expect(toPlacePhoto('a.jpg', one({ short: 'CC BY-ND 2.0', id: 'cc-by-nd-2.0' }))).toBeNull();
    expect(toPlacePhoto('a.jpg', one({ short: 'Fair use', id: 'fair use' }))).toBeNull();
  });

  it('rejects non-raster files, tiny originals and image URLs on other hosts', () => {
    const one = (overrides: Record<string, unknown>) => info('a.jpg', overrides).imageinfo[0];
    expect(toPlacePhoto('a.jpg', one({ mime: 'image/svg+xml' }))).toBeNull();
    expect(toPlacePhoto('a.jpg', one({ width: 200 }))).toBeNull();
    expect(toPlacePhoto('a.jpg', one({ thumburl: 'https://evil.example/a.jpg' }))).toBeNull();
  });

  it('tries the next match when the best photo fails the license check', async () => {
    const { client } = fakeWikimedia(
      [
        { id: 'Q6', dist: 10, labels: { en: 'Old Bridge' }, p18: 'A.jpg' },
        { id: 'Q7', dist: 100, labels: { en: 'Old Bridge' }, p18: 'B.jpg' },
      ],
      [info('A.jpg', {}, { short: 'CC BY-NC 2.0', id: 'cc-by-nc-2.0' }), info('B.jpg')],
    );
    expect(
      (await new WikimediaPlacePhotoLookup(client).find({ name: 'Old Bridge', ...ROME }))
        ?.fileTitle,
    ).toBe('B.jpg');
  });

  it('throws on upstream failure, never "no photo" (the caller tries again later)', async () => {
    for (const fail of ['geosearch', 'wbgetentities', 'wbgetclaims', 'imageinfo']) {
      const { client } = fakeWikimedia(
        [{ id: 'Q10285', dist: 13, labels: { en: 'Colosseum' }, p18: 'C.jpg' }],
        [info('C.jpg')],
        fail,
      );
      await expect(
        new WikimediaPlacePhotoLookup(client).find({ name: 'Colosseum', ...ROME }),
      ).rejects.toThrow();
    }
  });

  it('an API error answer ("too busy", 200 with { error }) is a failure, not "no photo"', async () => {
    const { client } = fakeWikimedia(
      [{ id: 'Q10285', dist: 13, labels: { en: 'Colosseum' }, p18: 'C.jpg' }],
      [],
      'geosearch:busy',
    );
    await expect(
      new WikimediaPlacePhotoLookup(client).find({ name: 'Colosseum', ...ROME }),
    ).rejects.toThrow(new WikimediaApiError('cirrussearch-too-busy-error'));
    expect(() => answerOrThrow(null)).toThrow(WikimediaApiError);
    expect(answerOrThrow({ query: {} })).toEqual({ query: {} });
  });

  it('has no photo when nothing is near', async () => {
    const { client, actions } = fakeWikimedia([]);
    expect(
      await new WikimediaPlacePhotoLookup(client).find({ name: 'Colosseum', ...ROME }),
    ).toBeNull();
    expect(actions()).toEqual(['geosearch']);
  });
});
