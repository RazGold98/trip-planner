import { BadGatewayException, GatewayTimeoutException, Logger } from '@nestjs/common';
import {
  commonsFileFromUrl,
  isFreeLicense,
  looksLikePhoto,
  plainText,
  WikimediaImageSource,
} from '../src/destinations/wikimedia-image.source';
import { WikimediaClient } from '../src/destinations/wikimedia.client';
import { jsonResponse } from './utils/google-test-helpers';

const CONTACT = 'ops@example.com';
const thumb = (file: string) =>
  `https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/${encodeURIComponent(file.replace(/ /g, '_'))}/1280px-${encodeURIComponent(file.replace(/ /g, '_'))}`;
const original = (file: string) =>
  `https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f7/${encodeURIComponent(file.replace(/ /g, '_'))}/3840px-${encodeURIComponent(file.replace(/ /g, '_'))}`;

type Info = {
  width?: number;
  height?: number;
  mime?: string;
  license?: string;
  licenseShort?: string;
  thumburl?: string;
  artist?: string;
};

/** A Commons imageinfo page for `file` (good, free, landscape by default). */
function infoPage(file: string, info: Info = {}) {
  return {
    title: `File:${file}`,
    imageinfo: [
      {
        width: info.width ?? 4000,
        height: info.height ?? 2600,
        mime: info.mime ?? 'image/jpeg',
        thumburl: info.thumburl ?? thumb(file),
        thumbwidth: 1280,
        thumbheight: 832,
        url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${file}`,
        descriptionurl: `https://commons.wikimedia.org/wiki/File:${file.replace(/ /g, '_')}`,
        extmetadata: {
          Artist: {
            value:
              info.artist ?? '<a href="//commons.wikimedia.org/wiki/User:Jane">Jane&nbsp;Doe</a>',
          },
          LicenseShortName: { value: info.licenseShort ?? 'CC BY-SA 4.0' },
          License: { value: info.license ?? 'cc-by-sa-4.0' },
          LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
        },
      },
    ],
  };
}

type Route = (url: URL) => Response | Error | Promise<Response> | undefined;

/** Answers each fetch from the first route that returns something; anything else is a test bug. */
function routeFetch(...routes: Route[]): jest.SpyInstance {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(String(input));
    for (const route of routes) {
      const r = await route(url);
      if (r instanceof Error) throw r;
      if (r) return r;
    }
    return new Response('{}', { status: 404 });
  });
}

const summaryRoute =
  (host: string, title: string, body: unknown, status = 200): Route =>
  (url) =>
    url.host === host && decodeURIComponent(url.pathname) === `/api/rest_v1/page/summary/${title}`
      ? jsonResponse(body, status)
      : undefined;

const imageInfoRoute =
  (pages: unknown[]): Route =>
  (url) =>
    url.host === 'commons.wikimedia.org' && url.searchParams.get('prop') === 'imageinfo'
      ? jsonResponse({ query: { pages } })
      : undefined;

function build() {
  const client = new WikimediaClient(CONTACT);
  client.retryDelayMs = 0;
  return { client, source: new WikimediaImageSource(client) };
}

const calledHosts = (spy: jest.SpyInstance) =>
  spy.mock.calls.map(([input]) => new URL(String(input)).host);

describe('WikimediaImageSource (unit, mocked fetch)', () => {
  beforeEach(() => {
    for (const m of ['log', 'warn', 'debug'] as const) {
      jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined);
    }
  });
  afterEach(() => jest.restoreAllMocks());

  it('uses the Hebrew Wikipedia lead image when it passes, with a 1280px thumbnail and plain-text author', async () => {
    const file = 'Berlin Museumsinsel.jpg';
    const spy = routeFetch(
      summaryRoute('he.wikipedia.org', 'Berlin', {
        type: 'standard',
        title: 'ברלין',
        originalimage: { source: original(file), width: 5000, height: 3000 },
      }),
      imageInfoRoute([infoPage(file)]),
    );

    const image = await build().source.find('Berlin', 'Germany');
    expect(image).toEqual({
      url: thumb(file),
      width: 1280,
      height: 832,
      author: 'Jane Doe',
      license: 'CC BY-SA 4.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Berlin_Museumsinsel.jpg',
      title: file,
    });
    expect(calledHosts(spy)).toEqual(['he.wikipedia.org', 'commons.wikimedia.org']);

    const info = new URL(String(spy.mock.calls[1][0]));
    expect(info.searchParams.get('iiurlwidth')).toBe('1280');
    expect(info.searchParams.get('titles')).toBe(`File:${file}`);
    const headers = (spy.mock.calls[0][1] as RequestInit).headers as Record<string, string>;
    expect(headers['User-Agent']).toMatch(/^TripPlanner\/1\.0 \(ops@example\.com\) Node\.js\//);
    expect((spy.mock.calls[0][1] as RequestInit).redirect).toBe('manual');
  });

  it('falls back to English Wikipedia (via title search) when Hebrew has nothing', async () => {
    const file = 'Lisbon view.jpg';
    const spy = routeFetch(
      summaryRoute('he.wikipedia.org', 'Lisbon', {}, 404),
      // Hebrew search finds nothing; English search finds the city's page.
      (url) =>
        url.pathname === '/w/rest.php/v1/search/title'
          ? jsonResponse({
              pages: url.host === 'he.wikipedia.org' ? [] : [{ key: 'Lisbon_(city)' }],
            })
          : undefined,
      // The plain title on English Wikipedia is a disambiguation page.
      summaryRoute('en.wikipedia.org', 'Lisbon', { type: 'disambiguation', title: 'Lisbon' }),
      summaryRoute('en.wikipedia.org', 'Lisbon_(city)', {
        type: 'standard',
        title: 'Lisbon (city)',
        originalimage: { source: original(file) },
      }),
      imageInfoRoute([infoPage(file)]),
    );

    const image = await build().source.find('Lisbon', 'Portugal');
    expect(image?.title).toBe(file);
    expect(calledHosts(spy)).toContain('en.wikipedia.org');
    const search = spy.mock.calls
      .map(([input]) => new URL(String(input)))
      .find((u) => u.host === 'he.wikipedia.org' && u.pathname.includes('search'));
    expect(search?.searchParams.get('q')).toBe('Lisbon, Portugal');
  });

  it('skips a map lead image and rejected candidates (flag, small, portrait, non-free, SVG) for the next good one', async () => {
    const good = 'Old town square.jpg';
    const spy = routeFetch(
      summaryRoute('he.wikipedia.org', 'Prague', {
        type: 'standard',
        title: 'פראג',
        originalimage: { source: original('Prague location map.jpg') },
      }),
      (url) =>
        url.host === 'he.wikipedia.org' && url.searchParams.get('prop') === 'images'
          ? jsonResponse({
              query: {
                pages: [
                  {
                    images: [
                      { title: 'File:Flag of Czech.png' },
                      { title: 'File:Coat of arms Prague.png' },
                      { title: 'File:Prague skyline.svg' },
                      { title: 'File:Small bridge.jpg' },
                      { title: 'File:Tower portrait.jpg' },
                      { title: 'File:Castle night.jpg' },
                      { title: `File:${good}` },
                    ],
                  },
                ],
              },
            })
          : undefined,
      imageInfoRoute([
        infoPage('Small bridge.jpg', { width: 800, height: 500 }),
        infoPage('Tower portrait.jpg', { width: 2000, height: 3000 }),
        infoPage('Castle night.jpg', {
          license: 'cc-by-nc-sa-2.0',
          licenseShort: 'CC BY-NC-SA 2.0',
        }),
        infoPage(good),
      ]),
    );

    const image = await build().source.find('Prague', 'Czechia');
    expect(image?.title).toBe(good);

    // The map lead image and the flag/coat/svg files were never sent to Commons.
    const asked = spy.mock.calls
      .map(([input]) => new URL(String(input)))
      .filter((u) => u.searchParams.get('prop') === 'imageinfo')
      .flatMap((u) => (u.searchParams.get('titles') ?? '').split('|'));
    expect(asked).toEqual([
      'File:Small bridge.jpg',
      'File:Tower portrait.jpg',
      'File:Castle night.jpg',
      `File:${good}`,
    ]);
  });

  it('returns null when no candidate passes', async () => {
    routeFetch(
      summaryRoute('he.wikipedia.org', 'Nowhere', { type: 'standard', title: 'Nowhere' }),
      summaryRoute('en.wikipedia.org', 'Nowhere', { type: 'standard', title: 'Nowhere' }),
      (url) =>
        url.searchParams.get('prop') === 'images'
          ? jsonResponse({ query: { pages: [{ images: [{ title: 'File:Nowhere map.png' }] }] } })
          : undefined,
    );
    await expect(build().source.find('Nowhere', undefined)).resolves.toBeNull();
  });

  it('ignores a lead image on another host or a local (non-Commons) upload', async () => {
    const spy = routeFetch(
      summaryRoute('he.wikipedia.org', 'Evil', {
        type: 'standard',
        title: 'Evil',
        originalimage: { source: 'https://evil.example.com/wikipedia/commons/a/ab/Evil.jpg' },
      }),
      summaryRoute('en.wikipedia.org', 'Evil', {
        type: 'standard',
        title: 'Evil',
        originalimage: { source: 'https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg' },
      }),
      (url) =>
        url.searchParams.get('prop') === 'images'
          ? jsonResponse({ query: { pages: [{}] } })
          : undefined,
    );
    await expect(build().source.find('Evil', undefined)).resolves.toBeNull();
    expect(calledHosts(spy)).not.toContain('evil.example.com');
    expect(calledHosts(spy)).not.toContain('commons.wikimedia.org');
  });

  it('rejects a thumbnail URL on a host outside the allowlist', async () => {
    const file = 'Good.jpg';
    routeFetch(
      summaryRoute('he.wikipedia.org', 'X', {
        type: 'standard',
        title: 'X',
        originalimage: { source: original(file) },
      }),
      summaryRoute('en.wikipedia.org', 'X', { type: 'standard', title: 'X' }),
      imageInfoRoute([infoPage(file, { thumburl: 'https://cdn.evil.example/Good.jpg' })]),
      (url) =>
        url.searchParams.get('prop') === 'images'
          ? jsonResponse({ query: { pages: [{}] } })
          : undefined,
    );
    await expect(build().source.find('X', undefined)).resolves.toBeNull();
  });

  it('does not follow a redirect to another host (502)', async () => {
    routeFetch((url) =>
      url.host === 'he.wikipedia.org'
        ? new Response(null, { status: 302, headers: { location: 'https://evil.example/x' } })
        : undefined,
    );
    await expect(build().source.find('Berlin', undefined)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('follows a same-host redirect (e.g. a wiki redirect page)', async () => {
    const file = 'Munich.jpg';
    routeFetch(
      (url) =>
        url.host === 'he.wikipedia.org' && url.pathname.endsWith('/Muenchen')
          ? new Response(null, { status: 302, headers: { location: 'Munich' } })
          : undefined,
      summaryRoute('he.wikipedia.org', 'Munich', {
        type: 'standard',
        title: 'Munich',
        originalimage: { source: original(file) },
      }),
      imageInfoRoute([infoPage(file)]),
    );
    await expect(build().source.find('Muenchen', undefined)).resolves.toMatchObject({
      title: file,
    });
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
    const file = 'Rome.jpg';
    let first = true;
    const spy = routeFetch(
      (url) => {
        if (url.host === 'he.wikipedia.org' && first) {
          first = false;
          return new TypeError('fetch failed');
        }
        return undefined;
      },
      summaryRoute('he.wikipedia.org', 'Rome', {
        type: 'standard',
        title: 'Rome',
        originalimage: { source: original(file) },
      }),
      imageInfoRoute([infoPage(file)]),
    );
    await expect(build().source.find('Rome', undefined)).resolves.toMatchObject({ title: file });
    expect(calledHosts(spy)).toEqual([
      'he.wikipedia.org',
      'he.wikipedia.org',
      'commons.wikimedia.org',
    ]);

    jest.restoreAllMocks();
    const five = routeFetch(() => jsonResponse({}, 503));
    await expect(build().source.find('Rome', undefined)).rejects.toBeInstanceOf(
      BadGatewayException,
    );
    expect(five).toHaveBeenCalledTimes(1);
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
    ['Harbour.png', true],
    ['Skyline.svg', false],
    ['Video.ogv', false],
    ['Berlin location map.jpg', false],
    ['Flag of Germany.png', false],
    ['Coat of arms of Berlin.png', false],
    ['Berlin Logo.png', false],
    ['Seal of the city.jpg', false],
    ['Locator Berlin.png', false],
    ['Diagram.png', false],
    ['Berlin Wappen.png', false],
  ])('looksLikePhoto(%s) = %s', (file, expected) => {
    expect(looksLikePhoto(file)).toBe(expected);
  });

  it.each([
    ['cc-by-sa-4.0', 'CC BY-SA 4.0', true],
    ['cc-by-2.0', 'CC BY 2.0', true],
    ['cc-by-sa-3.0-de', 'CC BY-SA 3.0 de', true],
    ['cc0', 'CC0', true],
    ['pd', 'Public domain', true],
    ['', 'Public domain', true],
    ['cc-by-nc-sa-2.0', 'CC BY-NC-SA 2.0', false],
    ['cc-by-nd-4.0', 'CC BY-ND 4.0', false],
    ['', 'Fair use', false],
    ['', '', false],
  ])('isFreeLicense(%s, %s) = %s', (id, name, expected) => {
    expect(isFreeLicense(id, name)).toBe(expected);
  });

  it('turns HTML author credits into short plain text', () => {
    expect(plainText('<a href="x">Jane&nbsp;Doe</a> (<i>talk</i>)')).toBe('Jane Doe ( talk )');
    expect(plainText(undefined)).toBe('');
    expect(plainText('x'.repeat(500))).toHaveLength(200);
  });
});
