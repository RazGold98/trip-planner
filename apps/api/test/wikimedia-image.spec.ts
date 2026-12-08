import { BadGatewayException, GatewayTimeoutException, Logger } from '@nestjs/common';
import {
  commonsFileFromUrl,
  isFreeLicense,
  isScenicChoice,
  looksLikePhoto,
  MAX_REQUESTS_PER_LOOKUP,
  plainText,
  WikimediaImageSource,
} from '../src/destinations/wikimedia-image.source';
import { WikimediaClient } from '../src/destinations/wikimedia.client';
import { jsonResponse } from './utils/google-test-helpers';

const CONTACT = 'ops@example.com';
const enc = (file: string) => encodeURIComponent(file.replace(/ /g, '_'));
const thumb = (file: string) =>
  `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${enc(file)}/1280px-${enc(file)}`;
const original = (file: string) =>
  `https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/${enc(file)}/3840px-${enc(file)}`;

type FileSpec = {
  width?: number;
  height?: number;
  mime?: string;
  license?: string;
  licenseShort?: string;
  thumburl?: string;
  description?: string;
  categories?: string[];
};

type Wiki = {
  /** title -> summary (missing = 404). */
  summaries?: Record<string, { lead?: string; type?: string; title?: string }>;
  /** title -> other-language title. */
  langlinks?: Record<string, string>;
  /** title -> file names on the page. */
  images?: Record<string, string[]>;
  /** search query -> article keys. */
  search?: Record<string, string[]>;
};

type FakeWikimedia = {
  he?: Wiki;
  en?: Wiki;
  files?: Record<string, FileSpec>;
  /** Commons search text (without " filetype:bitmap") -> file names. */
  commonsSearch?: Record<string, string[]>;
  /** en.wikipedia GeoSearch answer, nearest first. */
  geo?: { title: string; description?: string; lead?: string }[];
};

function infoFor(file: string, spec: FileSpec) {
  return {
    width: spec.width ?? 4000,
    height: spec.height ?? 2600,
    mime: spec.mime ?? 'image/jpeg',
    thumburl: spec.thumburl ?? thumb(file),
    thumbwidth: 1280,
    thumbheight: 832,
    descriptionurl: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, '_')}`,
    extmetadata: {
      Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Jane">Jane&nbsp;Doe</a>' },
      LicenseShortName: { value: spec.licenseShort ?? 'CC BY-SA 4.0' },
      License: { value: spec.license ?? 'cc-by-sa-4.0' },
      LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
      ImageDescription: { value: spec.description ?? '' },
      Categories: { value: (spec.categories ?? []).join('|') },
    },
  };
}

/** Mocks fetch with a small fake of the Wikipedia / Commons endpoints we call. */
function fakeWikimedia(fake: FakeWikimedia): jest.SpyInstance {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    const wiki =
      url.host === 'he.wikipedia.org'
        ? fake.he
        : url.host === 'en.wikipedia.org'
          ? fake.en
          : undefined;
    const p = url.searchParams;

    if (wiki && url.pathname.startsWith('/api/rest_v1/page/summary/')) {
      const title = decodeURIComponent(
        url.pathname.slice('/api/rest_v1/page/summary/'.length),
      ).replace(/_/g, ' ');
      const s = wiki.summaries?.[title];
      if (!s)
        return jsonResponse(
          { type: 'https://mediawiki.org/wiki/HyperSwitch/errors/not_found' },
          404,
        );
      return jsonResponse({
        type: s.type ?? 'standard',
        title: s.title ?? title,
        ...(s.lead
          ? { originalimage: { source: original(s.lead), width: 5000, height: 3000 } }
          : {}),
      });
    }
    if (wiki && url.pathname === '/w/rest.php/v1/search/title') {
      return jsonResponse({
        pages: (wiki.search?.[p.get('q') ?? ''] ?? []).map((key) => ({ key })),
      });
    }
    if (url.host === 'en.wikipedia.org' && p.get('generator') === 'geosearch') {
      return jsonResponse({
        query: {
          pages: (fake.geo ?? []).map((page, index) => ({
            title: page.title,
            index: index + 1,
            ...(page.description ? { description: page.description } : {}),
            ...(page.lead ? { original: { source: original(page.lead) } } : {}),
          })),
        },
      });
    }
    if (wiki && p.get('action') === 'query') {
      const title = p.get('titles') ?? '';
      const props = (p.get('prop') ?? '').split('|');
      const other = wiki.langlinks?.[title];
      return jsonResponse({
        query: {
          pages: [
            {
              title,
              ...(props.includes('images')
                ? {
                    images: (wiki.images?.[title] ?? []).map((f) => ({
                      ns: 6,
                      title: `File:${f}`,
                    })),
                  }
                : {}),
              ...(props.includes('langlinks') && other
                ? { langlinks: [{ lang: p.get('lllang'), title: other }] }
                : {}),
            },
          ],
        },
      });
    }
    if (url.host === 'commons.wikimedia.org' && p.get('generator') === 'search') {
      const q = (p.get('gsrsearch') ?? '').replace(/ filetype:bitmap$/, '');
      const files = fake.commonsSearch?.[q] ?? [];
      return jsonResponse({
        query: {
          pages: files.map((file, index) => ({
            title: `File:${file}`,
            index: index + 1,
            imageinfo: [infoFor(file, fake.files?.[file] ?? {})],
          })),
        },
      });
    }
    if (url.host === 'commons.wikimedia.org' && p.get('prop') === 'imageinfo') {
      const titles = (p.get('titles') ?? '').split('|');
      return jsonResponse({
        query: {
          pages: titles.map((t) => {
            const file = t.replace(/^File:/, '');
            const spec = fake.files?.[file];
            return spec
              ? { title: t, imageinfo: [infoFor(file, spec)] }
              : { title: t, missing: true };
          }),
        },
      });
    }
    return jsonResponse({}, 404);
  });
}

function build(curated: Record<string, string> = {}) {
  const client = new WikimediaClient(CONTACT);
  client.retryDelayMs = 0;
  return { client, source: new WikimediaImageSource(client, curated) };
}

const hosts = (spy: jest.SpyInstance) =>
  spy.mock.calls.map(([input]) => new URL(String(input)).host);

/** Prague: Hebrew article with an English langlink, and English page images. */
const PRAGUE_ARTICLES = {
  he: {
    summaries: { Prague: { title: 'פראג', lead: 'Prague 2020.jpg' } },
    langlinks: { פראג: 'Prague' },
  },
  en: {
    summaries: { Prague: { title: 'Prague', lead: 'Prague 2020.jpg' } },
    images: {
      Prague: [
        'Flag of the Czech Republic.png',
        'Brno panorama 2019.jpg',
        'Pride parade Prague 2018.jpg',
        'Prague street corner.jpg',
        'Prague Castle and Charles Bridge skyline.jpg',
      ],
    },
  },
};

describe('WikimediaImageSource (unit, mocked fetch)', () => {
  beforeEach(() => {
    for (const m of ['log', 'warn', 'debug'] as const) {
      jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined);
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('prefers a skyline photo over a street photo and the lead image, and reports why', async () => {
    const spy = fakeWikimedia({
      ...PRAGUE_ARTICLES,
      files: {
        'Prague 2020.jpg': { categories: ['Prague'] },
        'Prague street corner.jpg': { categories: ['Streets in Prague'] },
        'Prague Castle and Charles Bridge skyline.jpg': {
          description: 'View of Prague Castle over the Vltava',
          categories: ['Skylines of Prague', 'Charles Bridge'],
          width: 4000,
        },
        'Brno panorama 2019.jpg': { categories: ['Panoramics of Brno'] },
        'Pride parade Prague 2018.jpg': { categories: ['Prague Pride 2018'] },
      },
    });

    const report = await build().source.explain('Prague', 'Czechia');
    expect(report.image?.title).toBe('Prague Castle and Charles Bridge skyline.jpg');
    expect(report.image?.url).toBe(thumb('Prague Castle and Charles Bridge skyline.jpg'));
    expect(report.image?.author).toBe('Jane Doe');
    expect(report.chosen?.reasons.join(' ')).toMatch(/scenic/);

    const byFile = new Map(report.candidates.map((c) => [c.file, c]));
    expect(byFile.get('Brno panorama 2019.jpg')?.rejected).toMatch(/does not mention|another city/);
    expect(byFile.get('Pride parade Prague 2018.jpg')?.rejected).toMatch(/people or event/);
    expect(byFile.has('Flag of the Czech Republic.png')).toBe(false); // filtered by name, never asked
    expect(byFile.get('Prague street corner.jpg')!.score!).toBeLessThan(
      byFile.get('Prague Castle and Charles Bridge skyline.jpg')!.score!,
    );
    expect(report.requests).toBeLessThanOrEqual(MAX_REQUESTS_PER_LOOKUP);
    expect(new Set(hosts(spy))).toEqual(
      new Set(['he.wikipedia.org', 'en.wikipedia.org', 'commons.wikimedia.org']),
    );
  });

  it('rejects a photo of another city even when a category mentions the destination', async () => {
    fakeWikimedia({
      he: { summaries: {} },
      en: {
        summaries: { Prague: { title: 'Prague', lead: 'Brno Spilberk view.jpg' } },
        images: { Prague: [] },
      },
      files: {
        'Brno Spilberk view.jpg': {
          description: 'View from Spilberk castle',
          categories: ['Views of Brno', 'Photographs by a Prague photographer'],
        },
      },
    });
    const report = await build().source.explain('Prague', 'Czechia');
    expect(report.image).toBeNull();
    expect(report.candidates[0].rejected).toMatch(/another city \(brno\)/);
  });

  it('ranks a crowd/event photo (only in its categories) below a skyline, or rejects it', async () => {
    fakeWikimedia({
      he: { summaries: {} },
      en: {
        summaries: { 'Tel Aviv': { title: 'Tel Aviv', lead: 'Tel Aviv 2019 06.jpg' } },
        images: { 'Tel Aviv': ['Tel Aviv skyline from Jaffa.jpg'] },
      },
      files: {
        'Tel Aviv 2019 06.jpg': {
          description: 'Crowd on Rothschild Boulevard',
          categories: ['Tel Aviv Pride Parade 2019', 'Crowds in Israel'],
        },
        'Tel Aviv skyline from Jaffa.jpg': { categories: ['Skylines of Tel Aviv', 'Jaffa'] },
      },
    });
    const report = await build().source.explain('Tel Aviv', 'Israel');
    expect(report.image?.title).toBe('Tel Aviv skyline from Jaffa.jpg');
    const crowd = report.candidates.find((c) => c.file === 'Tel Aviv 2019 06.jpg')!;
    expect(crowd.rejected ?? '').toMatch(/below|people|event/);
  });

  it('uses Commons search results ("<city> skyline") when the article has no good photo', async () => {
    const spy = fakeWikimedia({
      he: { summaries: {} },
      en: {
        summaries: { Lisbon: { title: 'Lisbon', lead: 'Lisbon metro logo.png' } },
        images: { Lisbon: [] },
      },
      commonsSearch: { 'Lisbon skyline': ['Lisboa skyline at dusk.jpg'], 'Lisbon cityscape': [] },
      files: { 'Lisboa skyline at dusk.jpg': { categories: ['Skylines of Lisbon'] } },
    });
    const report = await build().source.explain('Lisbon', 'Portugal');
    expect(report.image?.title).toBe('Lisboa skyline at dusk.jpg');
    expect(report.chosen?.sources).toEqual(['search']);
    const searches = spy.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((u) => u.searchParams.get('generator') === 'search')
      .map((u) => u.searchParams.get('gsrsearch'));
    expect(searches).toEqual([
      'Lisbon skyline filetype:bitmap',
      'Lisbon cityscape filetype:bitmap',
    ]);
  });

  it('uses a curated file first, still checking its license', async () => {
    const spy = fakeWikimedia({
      files: { 'Curated Prague view.jpg': { categories: [] } },
    });
    const report = await build({ 'prague|czechia': 'Curated Prague view.jpg' }).source.explain(
      ' Prague ',
      'Czechia',
    );
    expect(report.image?.title).toBe('Curated Prague view.jpg');
    expect(report.chosen?.sources).toEqual(['curated']);
    expect(hosts(spy)).toEqual(['commons.wikimedia.org']);
  });

  it('falls back to the automatic choice when the curated file is not freely licensed', async () => {
    fakeWikimedia({
      ...PRAGUE_ARTICLES,
      files: {
        'Curated but NC.jpg': { license: 'cc-by-nc-4.0', licenseShort: 'CC BY-NC 4.0' },
        'Prague 2020.jpg': { categories: ['Prague'] },
      },
    });
    const report = await build({ 'prague|czechia': 'Curated but NC.jpg' }).source.explain(
      'Prague',
      'Czechia',
    );
    expect(report.image?.title).toBe('Prague 2020.jpg');
    expect(report.candidates[0]).toMatchObject({
      file: 'Curated but NC.jpg',
      rejected: expect.any(String),
    });
  });

  it('rejects small, portrait, non-free and off-host images', async () => {
    fakeWikimedia({
      he: { summaries: {} },
      en: {
        summaries: { Rome: { title: 'Rome' } },
        images: {
          Rome: [
            'Rome small view.jpg',
            'Rome tower portrait.jpg',
            'Rome NC view.jpg',
            'Rome evil host view.jpg',
          ],
        },
      },
      files: {
        'Rome small view.jpg': { width: 900, height: 600 },
        'Rome tower portrait.jpg': { width: 2000, height: 3000 },
        'Rome NC view.jpg': { license: 'cc-by-nc-sa-2.0', licenseShort: 'CC BY-NC-SA 2.0' },
        'Rome evil host view.jpg': { thumburl: 'https://cdn.evil.example/x.jpg' },
      },
    });
    const report = await build().source.explain('Rome', 'Italy');
    expect(report.image).toBeNull();
    expect(report.candidates.every((c) => c.rejected)).toBe(true);
  });

  it('never exceeds the request budget', async () => {
    const spy = fakeWikimedia({
      he: { summaries: {}, search: {} },
      en: {
        summaries: { Big: { title: 'Big' } },
        images: { Big: Array.from({ length: 30 }, (_, i) => `Big view ${i}.jpg`) },
      },
      commonsSearch: { 'Big skyline': [], 'Big cityscape': [] },
      files: {},
    });
    await build().source.explain('Big', 'Country');
    expect(spy.mock.calls.length).toBeLessThanOrEqual(MAX_REQUESTS_PER_LOOKUP);
  });

  it('ignores a lead image on another host or a local (non-Commons) upload', async () => {
    const spy = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes('/page/summary/')) {
        return jsonResponse({
          type: 'standard',
          title: 'Evil',
          originalimage: {
            source:
              url.host === 'he.wikipedia.org'
                ? 'https://evil.example.com/wikipedia/commons/a/ab/Evil.jpg'
                : 'https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg',
          },
        });
      }
      return jsonResponse({ query: { pages: [{}] } });
    });
    await expect(build().source.find('Evil', undefined)).resolves.toBeNull();
    expect(hosts(spy)).not.toContain('evil.example.com');
    const commonsTitles = spy.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((u) => u.searchParams.get('prop') === 'imageinfo' && u.searchParams.get('titles'));
    expect(commonsTitles).toHaveLength(0);
  });

  it('does not follow a redirect to another host (502)', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } }),
      );
    await expect(build().source.find('Berlin', undefined)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('times out with a 504 and does not retry', async () => {
    const spy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        (_input, init) =>
          new Promise((_resolve, reject) =>
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('aborted', 'AbortError')),
            ),
          ),
      );
    const { client, source } = build();
    client.timeoutMs = 20;
    await expect(source.find('Berlin', undefined)).rejects.toBeInstanceOf(GatewayTimeoutException);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('retries once on a network error, but not on a 5xx', async () => {
    let calls = 0;
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      return jsonResponse({}, 404);
    });
    await expect(build().source.find('Nowhere', undefined)).resolves.toBeNull();
    expect(calls).toBeGreaterThan(1);

    jest.restoreAllMocks();
    const five = jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({}, 503));
    await expect(build().source.find('Rome', undefined)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(five).toHaveBeenCalledTimes(1);
  });

  it('sends the descriptive User-Agent and never follows redirects automatically', async () => {
    const spy = fakeWikimedia({ he: { summaries: {} }, en: { summaries: {} } });
    await build().source.find('Nowhere', undefined);
    const init = spy.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['User-Agent']).toMatch(
      /^TripPlanner\/1\.0 \(ops@example\.com\) Node\.js\//,
    );
    expect(init.redirect).toBe('manual');
  });
});

describe('WikimediaImageSource coordinates and country steps (unit, mocked fetch)', () => {
  beforeEach(() => {
    for (const m of ['log', 'warn', 'debug'] as const) {
      jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined);
    }
  });
  afterEach(() => jest.restoreAllMocks());

  const RIO_GEO = [
    {
      title: 'Centro (Rio de Janeiro)',
      description: 'Neighborhood in Rio de Janeiro',
      lead: 'Centro.jpg',
    },
    { title: 'Theatro Municipal', description: 'Theatre building', lead: 'Theatro.jpg' },
    {
      title: 'Rio de Janeiro',
      description: 'Capital city of the state of Rio de Janeiro, Brazil',
      lead: 'Rio de Janeiro skyline.jpg',
    },
  ];

  it('uses the lead image of the nearest city article (2 requests), with attribution', async () => {
    const spy = fakeWikimedia({
      geo: RIO_GEO,
      files: {
        'Centro.jpg': {},
        'Theatro.jpg': {},
        'Rio de Janeiro skyline.jpg': {},
      },
    });
    const image = await build().source.findByCoordinates(-22.9068, -43.1729);
    expect(image).toMatchObject({
      title: 'Rio de Janeiro skyline.jpg',
      author: 'Jane Doe',
      license: 'CC BY-SA 4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Rio_de_Janeiro_skyline.jpg',
    });
    expect(spy).toHaveBeenCalledTimes(2);
    const geo = new URL(String(spy.mock.calls[0][0]));
    expect(geo.host).toBe('en.wikipedia.org');
    expect(geo.searchParams.get('ggscoord')).toBe('-22.9068|-43.1729');
    expect(geo.searchParams.get('ggsradius')).toBe('10000');
    // Only the city's file is asked from Commons.
    const info = new URL(String(spy.mock.calls[1][0]));
    expect(info.searchParams.get('titles')).toBe('File:Rio de Janeiro skyline.jpg');
  });

  it('keeps the size, orientation and license checks', async () => {
    fakeWikimedia({
      geo: [RIO_GEO[2]],
      files: { 'Rio de Janeiro skyline.jpg': { width: 2000, height: 3000 } },
    });
    await expect(build().source.findByCoordinates(-22.9, -43.17)).resolves.toBeNull();
    jest.restoreAllMocks();
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    fakeWikimedia({
      geo: [RIO_GEO[2]],
      files: {
        'Rio de Janeiro skyline.jpg': { license: 'cc-by-nc-4.0', licenseShort: 'CC BY-NC 4.0' },
      },
    });
    await expect(build().source.findByCoordinates(-22.9, -43.17)).resolves.toBeNull();
  });

  it('returns null (one request) when no city article is near', async () => {
    const spy = fakeWikimedia({ geo: RIO_GEO.slice(0, 2) });
    await expect(build().source.findByCoordinates(-22.9, -43.17)).resolves.toBeNull();
    expect(hosts(spy)).toEqual(['en.wikipedia.org']);
  });

  it('throws on a Wikimedia error (so the chain does not cache "no image")', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({}, 500));
    await expect(build().source.findByCoordinates(1, 2)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('accepts a country photo only when it is scored as a city view or landscape', async () => {
    fakeWikimedia({
      en: {
        summaries: { Brazil: { title: 'Brazil', lead: 'Brazil skyline panorama.jpg' } },
      },
      files: { 'Brazil skyline panorama.jpg': { description: 'Skyline panorama of Brazil' } },
    });
    const scenic = await build().source.findCountry('Brazil');
    expect(scenic?.title).toBe('Brazil skyline panorama.jpg');

    jest.restoreAllMocks();
    for (const m of ['log', 'warn', 'debug'] as const) {
      jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined);
    }
    fakeWikimedia({
      en: { summaries: { Brazil: { title: 'Brazil', lead: 'Brazil 2019.jpg' } } },
      files: { 'Brazil 2019.jpg': { description: 'Brazil' } },
    });
    await expect(build().source.findCountry('Brazil')).resolves.toBeNull();
  });

  it('isScenicChoice: curated or scenic reasons only', () => {
    const image = { title: 'x' } as never;
    const report = (reasons: string[]) => ({
      image,
      chosen: { file: 'x', sources: [], reasons },
      candidates: [],
      names: [],
      requests: 1,
    });
    expect(isScenicChoice(report(['curated']))).toBe(true);
    expect(isScenicChoice(report(['+10 scenic: skyline']))).toBe(true);
    expect(isScenicChoice(report(['+20 names the city']))).toBe(false);
    expect(isScenicChoice({ ...report(['curated']), image: null })).toBe(false);
  });
});

describe('Wikimedia helpers (unit)', () => {
  it('reads the Commons file name from upload and thumb URLs only', () => {
    expect(
      commonsFileFromUrl(
        'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/Museumsinsel_Berlin_%28cropped%29.jpg/3840px-x.jpg?utm=1',
      ),
    ).toBe('Museumsinsel Berlin (cropped).jpg');
    expect(commonsFileFromUrl('https://upload.wikimedia.org/wikipedia/commons/2/2b/A_b.jpg')).toBe(
      'A b.jpg',
    );
    expect(commonsFileFromUrl('https://upload.wikimedia.org/wikipedia/en/2/2b/Poster.jpg')).toBe(
      undefined,
    );
    expect(commonsFileFromUrl('https://evil.example/wikipedia/commons/2/2b/A.jpg')).toBe(undefined);
    expect(commonsFileFromUrl('not a url')).toBe(undefined);
  });

  it.each([
    ['Old town.jpg', true],
    ['Beach.JPEG', true],
    ['View.webp', true],
    ['Skyline.svg', false],
    ['Berlin location map.jpg', false],
    ['Flag of Germany.png', false],
    ['Coat of arms of Berlin.png', false],
    ['Berlin Wappen.png', false],
  ])('looksLikePhoto(%s) = %s', (file, expected) => {
    expect(looksLikePhoto(file)).toBe(expected);
  });

  it.each([
    ['cc-by-sa-4.0', 'CC BY-SA 4.0', true],
    ['cc-by-2.0', 'CC BY 2.0', true],
    ['cc0', 'CC0', true],
    ['pd', 'Public domain', true],
    ['cc-by-nc-sa-2.0', 'CC BY-NC-SA 2.0', false],
    ['cc-by-nd-4.0', 'CC BY-ND 4.0', false],
    ['', 'Fair use', false],
  ])('isFreeLicense(%s, %s) = %s', (id, name, expected) => {
    expect(isFreeLicense(id, name)).toBe(expected);
  });

  it('turns HTML author credits into short plain text', () => {
    expect(plainText('<a href="x">Jane&nbsp;Doe</a> (<i>talk</i>)')).toBe('Jane Doe ( talk )');
    expect(plainText('x'.repeat(500))).toHaveLength(200);
  });
});
