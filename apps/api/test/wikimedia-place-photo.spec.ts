import type { WikimediaApiHost, WikimediaClient } from '../src/destinations/wikimedia.client';
import {
  fileFromP18,
  nearbyItemsQuery,
  PLACE_THUMB_WIDTH,
  toPlacePhoto,
  WikimediaPlacePhotoLookup,
} from '../src/place-photos/wikimedia-place-photo.lookup';

const FILE_PATH = 'http://commons.wikimedia.org/wiki/Special:FilePath/';

const row = (item: string, file: string, label: string, dist = '0.05', lang = 'en') => ({
  item: { value: `http://www.wikidata.org/entity/${item}` },
  image: { value: `${FILE_PATH}${encodeURIComponent(file)}` },
  dist: { value: dist },
  label: { value: label, 'xml:lang': lang },
});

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

/** A WikimediaClient stand-in: canned answers per host, every call recorded. No network. */
function fakeClient(answers: Partial<Record<WikimediaApiHost, unknown>>) {
  const calls: { host: string; query: Record<string, string> }[] = [];
  const client = {
    getJson: (host: WikimediaApiHost, _path: string, query: Record<string, string> = {}) => {
      calls.push({ host, query });
      const answer = answers[host];
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  } as unknown as WikimediaClient;
  return { client, calls };
}

const ROME = { lat: 41.8902, lng: 12.4922 };

describe('Wikimedia place photo lookup', () => {
  it('picks the P18 photo of the item whose label matches, with author and license', async () => {
    const { client, calls } = fakeClient({
      'query.wikidata.org': {
        results: {
          bindings: [
            row('Q1', 'Arch of Constantine.jpg', 'Arch of Constantine', '0.15'),
            row('Q10285', 'Colosseo 2020.jpg', 'Colosseum', '0.02'),
            row('Q10285', 'Colosseo 2020.jpg', 'Colosseo', '0.02', 'it'),
          ],
        },
      },
      'commons.wikimedia.org': { query: { pages: [info('Colosseo 2020.jpg')] } },
    });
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
    expect(calls.map((call) => call.host)).toEqual(['query.wikidata.org', 'commons.wikimedia.org']);
    expect(calls[1].query.titles).toBe('File:Colosseo 2020.jpg');
    expect(calls[1].query.iiurlwidth).toBe(String(PLACE_THUMB_WIDTH));
  });

  it('matches a local-language label', async () => {
    const { client } = fakeClient({
      'query.wikidata.org': {
        results: { bindings: [row('Q2', 'Trevi.jpg', 'Fontana di Trevi', '0.01', 'it')] },
      },
      'commons.wikimedia.org': { query: { pages: [info('Trevi.jpg')] } },
    });
    const photo = await new WikimediaPlacePhotoLookup(client).find({
      name: 'Fontana di Trevi',
      ...ROME,
    });
    expect(photo?.fileTitle).toBe('Trevi.jpg');
  });

  it('has no photo without a confident name match (no Commons request)', async () => {
    const { client, calls } = fakeClient({
      'query.wikidata.org': { results: { bindings: [row('Q3', 'Park.jpg', 'Central Park')] } },
    });
    expect(
      await new WikimediaPlacePhotoLookup(client).find({ name: 'Central Park Zoo', ...ROME }),
    ).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('skips logos, maps, flags, coats of arms and SVG files', async () => {
    const { client, calls } = fakeClient({
      'query.wikidata.org': {
        results: {
          bindings: [
            row('Q4', 'Museum logo.jpg', 'City Museum'),
            row('Q4', 'City Museum.svg', 'City Museum'),
            row('Q4', 'Coat of arms.png', 'City Museum'),
          ],
        },
      },
    });
    expect(
      await new WikimediaPlacePhotoLookup(client).find({ name: 'City Museum', ...ROME }),
    ).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('keeps free licenses only (no NC / ND, no unknown license)', () => {
    expect(toPlacePhoto('a.jpg', info('a.jpg').imageinfo[0])).not.toBeNull();
    expect(
      toPlacePhoto('a.jpg', info('a.jpg', {}, { short: 'CC0', id: 'cc0' }).imageinfo[0]),
    ).not.toBeNull();
    expect(
      toPlacePhoto('a.jpg', info('a.jpg', {}, { short: 'Public domain', id: 'pd' }).imageinfo[0]),
    ).not.toBeNull();
    expect(
      toPlacePhoto(
        'a.jpg',
        info('a.jpg', {}, { short: 'CC BY-NC-SA 4.0', id: 'cc-by-nc-sa-4.0' }).imageinfo[0],
      ),
    ).toBeNull();
    expect(
      toPlacePhoto(
        'a.jpg',
        info('a.jpg', {}, { short: 'CC BY-ND 2.0', id: 'cc-by-nd-2.0' }).imageinfo[0],
      ),
    ).toBeNull();
    expect(
      toPlacePhoto('a.jpg', info('a.jpg', {}, { short: 'Fair use', id: 'fair use' }).imageinfo[0]),
    ).toBeNull();
  });

  it('rejects non-raster files, tiny originals and image URLs on other hosts', () => {
    expect(toPlacePhoto('a.jpg', info('a.jpg', { mime: 'image/svg+xml' }).imageinfo[0])).toBeNull();
    expect(toPlacePhoto('a.jpg', info('a.jpg', { width: 200 }).imageinfo[0])).toBeNull();
    expect(
      toPlacePhoto('a.jpg', info('a.jpg', { thumburl: 'https://evil.example/a.jpg' }).imageinfo[0]),
    ).toBeNull();
  });

  it('tries the next match when the best photo fails the license check', async () => {
    const { client } = fakeClient({
      'query.wikidata.org': {
        results: {
          bindings: [
            row('Q5', 'A.jpg', 'Old Bridge', '0.01'),
            row('Q6', 'B.jpg', 'Old Bridge', '0.10'),
          ],
        },
      },
      'commons.wikimedia.org': {
        query: {
          pages: [info('A.jpg', {}, { short: 'CC BY-NC 2.0', id: 'cc-by-nc-2.0' }), info('B.jpg')],
        },
      },
    });
    expect(
      (await new WikimediaPlacePhotoLookup(client).find({ name: 'Old Bridge', ...ROME }))
        ?.fileTitle,
    ).toBe('B.jpg');
  });

  it('throws on upstream failure (the caller falls back without caching it)', async () => {
    const { client } = fakeClient({ 'query.wikidata.org': new Error('timeout') });
    await expect(
      new WikimediaPlacePhotoLookup(client).find({ name: 'Colosseum', ...ROME }),
    ).rejects.toThrow();
  });

  it('builds a query around the point with a 200 m radius', () => {
    const query = nearbyItemsQuery(41.89, 12.49);
    expect(query).toContain('Point(12.49 41.89)');
    expect(query).toContain('wikibase:radius "0.2"');
    expect(query).toContain('wdt:P18');
    expect(fileFromP18(`${FILE_PATH}Colosseo_2020.jpg`)).toBe('Colosseo 2020.jpg');
    expect(fileFromP18('https://example.com/x.jpg')).toBeUndefined();
  });
});
