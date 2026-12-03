import { Logger } from '@nestjs/common';
import { type DestinationImage, DestinationImageSource } from './destination-image.types';
import {
  WIKIMEDIA_IMAGE_HOSTS,
  type WikimediaApiHost,
  WikimediaClient,
  WikimediaNotFoundError,
} from './wikimedia.client';

/** A standard Wikimedia thumbnail width (other widths are rejected for direct requests). */
export const THUMB_WIDTH = 1280;
export const MIN_IMAGE_WIDTH = 1000;
/** Wider than this is a panorama strip, not a hero photo. */
const MAX_ASPECT_RATIO = 2.5;
/** Commons imageinfo with extmetadata is expensive: ask for a few files at a time. */
const CANDIDATE_BATCH = 5;
const RASTER_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const RASTER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Maps, flags, coats of arms, logos... are not photos of the place. */
const NOT_A_PHOTO =
  /map|flag|coat|arms|logo|seal|locator|diagram|location|emblem|wappen|karte|icon|symbol/i;

type Summary = {
  type?: string;
  title?: string;
  originalimage?: { source?: string; width?: number; height?: number };
};
type SearchResult = { pages?: { key?: string; title?: string }[] };
type ImagesResult = { query?: { pages?: { images?: { title?: string }[] }[] } };
type MetaValue = { value?: unknown };
type ImageInfo = {
  url?: string;
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  width?: number;
  height?: number;
  mime?: string;
  descriptionurl?: string;
  extmetadata?: Record<string, MetaValue | undefined>;
};
type ImageInfoResult = {
  query?: {
    normalized?: { from: string; to: string }[];
    pages?: { title?: string; missing?: boolean; imageinfo?: ImageInfo[] }[];
  };
};

const WIKIS: WikimediaApiHost[] = ['he.wikipedia.org', 'en.wikipedia.org'];

/**
 * Finds a freely licensed, landscape photo of a city on Wikipedia / Commons:
 * Hebrew Wikipedia first, then English. For each, the page's lead image, then the
 * other images on the page. Only Commons files (not local fair-use uploads) with a
 * free license (CC BY, CC BY-SA, CC0, public domain) are accepted.
 */
export class WikimediaImageSource extends DestinationImageSource {
  private readonly logger = new Logger(WikimediaImageSource.name);

  constructor(private readonly client: WikimediaClient) {
    super();
  }

  async find(city: string, country: string | undefined): Promise<DestinationImage | null> {
    for (const wiki of WIKIS) {
      const page = await this.findPage(wiki, city, country);
      if (!page) continue;

      const lead = commonsFileFromUrl(page.summary.originalimage?.source);
      if (lead) {
        const image = await this.firstSuitable([lead]);
        if (image) return image;
      }

      const others = (await this.pageImages(wiki, page.title)).filter(
        (file) => file !== lead && looksLikePhoto(file),
      );
      for (let i = 0; i < others.length; i += CANDIDATE_BATCH) {
        const image = await this.firstSuitable(others.slice(i, i + CANDIDATE_BATCH));
        if (image) return image;
      }
    }
    return null;
  }

  /** The city's article: its title directly, else a title search for "city, country". */
  private async findPage(
    wiki: WikimediaApiHost,
    city: string,
    country: string | undefined,
  ): Promise<{ title: string; summary: Summary } | null> {
    const direct = await this.summary(wiki, city);
    if (direct && direct.type === 'standard')
      return { title: direct.title ?? city, summary: direct };

    const query = country ? `${city}, ${country}` : city;
    const search = await this.client.getJson<SearchResult>(wiki, '/w/rest.php/v1/search/title', {
      q: query,
      limit: '3',
    });
    for (const hit of search.pages ?? []) {
      const title = hit.key ?? hit.title;
      if (!title) continue;
      const summary = await this.summary(wiki, title);
      if (summary && summary.type === 'standard') return { title: summary.title ?? title, summary };
    }
    return null;
  }

  private async summary(wiki: WikimediaApiHost, title: string): Promise<Summary | null> {
    try {
      return await this.client.getJson<Summary>(
        wiki,
        `/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      );
    } catch (err) {
      if (err instanceof WikimediaNotFoundError) return null;
      throw err;
    }
  }

  /** File names on the page (prop=images), in page order. */
  private async pageImages(wiki: WikimediaApiHost, title: string): Promise<string[]> {
    const result = await this.client.getJson<ImagesResult>(wiki, '/w/api.php', {
      action: 'query',
      format: 'json',
      formatversion: '2',
      prop: 'images',
      imlimit: '50',
      titles: title,
    });
    return (result.query?.pages?.[0]?.images ?? [])
      .map((image) => image.title?.replace(/^[^:]+:/, ''))
      .filter((name): name is string => !!name);
  }

  /** The first file (in the given order) that passes every check, from one Commons request. */
  private async firstSuitable(files: string[]): Promise<DestinationImage | null> {
    const candidates = files.filter(looksLikePhoto);
    if (candidates.length === 0) return null;

    const result = await this.client.getJson<ImageInfoResult>(
      'commons.wikimedia.org',
      '/w/api.php',
      {
        action: 'query',
        format: 'json',
        formatversion: '2',
        prop: 'imageinfo',
        iiprop: 'url|size|mime|extmetadata',
        iiurlwidth: String(THUMB_WIDTH),
        iiextmetadatafilter: 'Artist|Credit|LicenseShortName|LicenseUrl|License|UsageTerms',
        titles: candidates.map((file) => `File:${file}`).join('|'),
      },
    );

    // Commons normalizes titles (underscores to spaces); map them back to our order.
    const normalized = new Map(
      (result.query?.normalized ?? []).map(({ from, to }) => [to, from] as const),
    );
    const byTitle = new Map(
      (result.query?.pages ?? []).map((page) => {
        const title = page.title ?? '';
        return [normalized.get(title) ?? title, page] as const;
      }),
    );

    for (const file of candidates) {
      const page = byTitle.get(`File:${file}`);
      if (!page || page.missing) continue;
      const image = toDestinationImage(file, page.imageinfo?.[0]);
      if (image) return image;
      this.logger.debug(`skipped candidate image (failed checks)`);
    }
    return null;
  }
}

/** The Commons file name in a Wikimedia image URL; undefined for local (non-Commons) files. */
export function commonsFileFromUrl(source: string | undefined): string | undefined {
  if (!source) return undefined;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return undefined;
  }
  if (!WIKIMEDIA_IMAGE_HOSTS.includes(url.host)) return undefined;
  // /wikipedia/commons/a/ab/File.jpg  or  /wikipedia/commons/thumb/a/ab/File.jpg/1280px-File.jpg
  const match = /^\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/]+)/.exec(
    url.pathname,
  );
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]).replace(/_/g, ' ');
  } catch {
    return undefined;
  }
}

/** Raster file whose name does not suggest a map, flag, coat of arms, logo... */
export function looksLikePhoto(file: string): boolean {
  return RASTER_EXTENSIONS.test(file) && !NOT_A_PHOTO.test(file);
}

/** Free licenses only: CC BY, CC BY-SA (any version), CC0, public domain. */
export function isFreeLicense(license: string, shortName: string): boolean {
  const id = license.toLowerCase().trim();
  const name = shortName.toLowerCase().trim();
  if (/(^|[-\s])(nc|nd)([-\s]|$)/.test(id) || /(^|[-\s])(nc|nd)([-\s]|$)/.test(name)) return false;
  if (id === 'cc0' || id.startsWith('pd') || name === 'cc0' || name.startsWith('public domain')) {
    return true;
  }
  return /^cc-by(-sa)?-\d/.test(id) || /^cc by(-sa)? \d/.test(name);
}

/** HTML (as in extmetadata) to short plain text. */
export function plainText(html: unknown): string {
  if (typeof html !== 'string') return '';
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function allowedImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, 'https://upload.wikimedia.org');
    return url.protocol === 'https:' && WIKIMEDIA_IMAGE_HOSTS.includes(url.host)
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function httpsUrlOn(value: unknown, host?: string): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, 'https://commons.wikimedia.org');
    if (url.protocol !== 'https:' || (host && url.host !== host)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function toDestinationImage(file: string, info: ImageInfo | undefined): DestinationImage | null {
  if (!info) return null;
  const width = info.width ?? 0;
  const height = info.height ?? 0;
  if (!info.mime || !RASTER_MIMES.has(info.mime)) return null;
  if (width < MIN_IMAGE_WIDTH || width <= height || width / height > MAX_ASPECT_RATIO) return null;

  const meta = info.extmetadata ?? {};
  const licenseId = plainText(meta.License?.value);
  const licenseName = plainText(meta.LicenseShortName?.value) || plainText(meta.UsageTerms?.value);
  if (!isFreeLicense(licenseId, licenseName)) return null;

  const url = allowedImageUrl(info.thumburl);
  const sourceUrl = httpsUrlOn(info.descriptionurl, 'commons.wikimedia.org');
  if (!url || !sourceUrl || !info.thumbwidth || !info.thumbheight) return null;

  return {
    url,
    width: info.thumbwidth,
    height: info.thumbheight,
    author: plainText(meta.Artist?.value) || plainText(meta.Credit?.value) || 'Wikimedia Commons',
    license: licenseName || licenseId,
    licenseUrl: httpsUrlOn(meta.LicenseUrl?.value) ?? null,
    sourceUrl,
    title: file,
  };
}
