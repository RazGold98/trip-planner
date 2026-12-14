import { Logger } from '@nestjs/common';
import { CURATED_IMAGES } from './curated-images';
import {
  type CandidateSource,
  cityNames,
  normalizeText,
  scoreCandidate,
} from './destination-image-scoring';
import { type DestinationImage, DestinationImageSource } from './destination-image.types';
import { destinationKey } from './destination-key';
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
/** Hard cap on Wikimedia requests per lookup (Wikimedia etiquette: keep it small). */
export const MAX_REQUESTS_PER_LOOKUP = 10;
/** At most this many requests at the same time (Wikimedia asks for 3 or fewer). */
const MAX_CONCURRENT = 3;
/** Images taken from the article's image list. */
const MAX_PAGE_IMAGES = 8;
/** Commons imageinfo with extmetadata is expensive: a few files per request. */
const INFO_BATCH = 5;
/** Results per Commons search ("<city> skyline", "<city> cityscape"). */
const SEARCH_LIMIT = 4;
/** A candidate must score at least this (people/event penalties can push it below). */
export const MIN_SCORE = 0;

const RASTER_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const RASTER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** Maps, flags, coats of arms, logos... are not photos of the place. */
const NOT_A_PHOTO =
  /map|flag|coat|arms|logo|seal|locator|diagram|location|emblem|wappen|karte|icon|symbol/i;
/** GeoSearch: up to 10 km around the point (the API maximum), nearest articles first. */
const GEO_RADIUS_M = 10_000;
const GEO_LIMIT = 20;
/** Lead images of the nearest city articles that are checked (one Commons request). */
const GEO_CANDIDATES = 3;
/** A Wikidata short description that marks a city or town article... */
const CITY_DESCRIPTION =
  /\b(city|capital|town|municipality|commune|metropolis|comune|municipio|megacity)\b/i;
/** ...and not a part of one, or a single building or site. */
const NOT_A_CITY_DESCRIPTION =
  /\b(district|neighbou?rhood|borough|suburb|ward|quarter|street|avenue|road|station|airport|building|church|cathedral|museum|park|square|stadium|hotel|school|university|hospital|former)\b/i;
const EXTMETADATA_KEYS =
  'Artist|Credit|LicenseShortName|LicenseUrl|License|UsageTerms|ImageDescription|ObjectName|Categories';

type Summary = {
  type?: string;
  title?: string;
  originalimage?: { source?: string; width?: number; height?: number };
};
type SearchResult = { pages?: { key?: string; title?: string }[] };
type PageQuery = {
  query?: {
    pages?: {
      title?: string;
      missing?: boolean;
      images?: { title?: string }[];
      langlinks?: { lang?: string; title?: string }[];
    }[];
  };
};
type GeoQuery = {
  query?: {
    pages?: {
      title?: string;
      index?: number;
      description?: string;
      original?: { source?: string };
    }[];
  };
};
type MetaValue = { value?: unknown };
type ImageInfo = {
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  width?: number;
  height?: number;
  mime?: string;
  descriptionurl?: string;
  extmetadata?: Record<string, MetaValue | undefined>;
};
type InfoPage = { title?: string; missing?: boolean; index?: number; imageinfo?: ImageInfo[] };
type ImageInfoResult = {
  query?: { normalized?: { from: string; to: string }[]; pages?: InfoPage[] };
};

/** One candidate and why it was (not) chosen. */
export type CandidateReport = {
  file: string;
  sources: CandidateSource[];
  score?: number;
  reasons: string[];
  rejected?: string;
};

export type LookupReport = {
  image: DestinationImage | null;
  chosen?: CandidateReport;
  candidates: CandidateReport[];
  names: string[];
  requests: number;
};

/** Counts requests and refuses once the per-lookup budget is spent. */
class Budget {
  used = 0;
  constructor(private readonly client: WikimediaClient) {}

  get left(): number {
    return MAX_REQUESTS_PER_LOOKUP - this.used;
  }

  /** null when the budget is spent (the step is skipped) or the answer is 404. */
  async get<T>(
    host: WikimediaApiHost,
    path: string,
    query?: Record<string, string>,
  ): Promise<T | null> {
    if (this.used >= MAX_REQUESTS_PER_LOOKUP) return null;
    this.used += 1;
    try {
      return await this.client.getJson<T>(host, path, query);
    } catch (err) {
      if (err instanceof WikimediaNotFoundError) return null;
      throw err;
    }
  }
}

/** Runs tasks with at most `limit` at once, keeping the result order. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Finds a freely licensed, representative photo of a city on Wikipedia / Commons.
 *
 * Candidates: a curated file (curated-images.ts) first; the lead images of the Hebrew
 * and English articles; up to 8 images from the article; and Commons searches for
 * "<city> skyline" and "<city> cityscape". Each must be a Commons raster file, landscape,
 * at least 1000px wide and freely licensed (CC BY, CC BY-SA, CC0, public domain), and
 * pass destination-image-scoring.ts: it must name the destination and not another
 * city, and people/event photos are rejected or ranked down. The best score wins.
 * At most 10 Wikimedia requests per lookup, 3 at a time.
 */
export class WikimediaImageSource extends DestinationImageSource {
  private readonly logger = new Logger(WikimediaImageSource.name);

  constructor(
    private readonly client: WikimediaClient,
    /** curated-images.ts by default; tests pass their own. */
    private readonly curated: Readonly<Record<string, string>> = CURATED_IMAGES,
  ) {
    super();
  }

  async find(city: string, country: string | undefined): Promise<DestinationImage | null> {
    return (await this.explain(city, country)).image;
  }

  /**
   * Wikipedia GeoSearch around the coordinates (en.wikipedia, 10 km): the nearest articles
   * whose short description says city / capital / town (and not district, building...),
   * their lead images, then the same hard checks as find(). 2 Wikimedia requests.
   */
  async findByCoordinates(lat: number, lng: number): Promise<DestinationImage | null> {
    return (await this.explainCoordinates(lat, lng)).image;
  }

  /** findByCoordinates with the articles it considered (for the check script). */
  async explainCoordinates(
    lat: number,
    lng: number,
  ): Promise<{ image: DestinationImage | null; articles: string[]; requests: number }> {
    const budget = new Budget(this.client);
    const result = await budget.get<GeoQuery>('en.wikipedia.org', '/w/api.php', {
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'geosearch',
      ggscoord: `${lat}|${lng}`,
      ggsradius: String(GEO_RADIUS_M),
      ggslimit: String(GEO_LIMIT),
      prop: 'pageimages|description',
      piprop: 'original',
    });
    const cities = [...(result?.query?.pages ?? [])]
      .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      .filter((page) => {
        const description = page.description ?? '';
        return CITY_DESCRIPTION.test(description) && !NOT_A_CITY_DESCRIPTION.test(description);
      });
    const articles = cities.map((page) => `${page.title ?? '?'} (${page.description ?? ''})`);
    const files = [
      ...new Set(
        cities
          .map((page) => commonsFileFromUrl(page.original?.source))
          .filter((file): file is string => !!file && looksLikePhoto(file)),
      ),
    ].slice(0, GEO_CANDIDATES);
    const infos = await this.imageInfo(budget, files);
    for (const file of files) {
      const info = infos.get(file);
      const image = info ? toDestinationImage(file, info) : null;
      if (image) return { image, articles, requests: budget.used };
    }
    return { image: null, articles, requests: budget.used };
  }

  /**
   * The country's photo, accepted only when the scoring saw a city view or landscape in it
   * ("scenic" words) or it is curated: never a flag, a map or a politician.
   */
  async findCountry(country: string): Promise<DestinationImage | null> {
    const report = await this.explain(country, undefined);
    return isScenicChoice(report) ? report.image : null;
  }

  /** The lookup with every candidate's score and reasons (used by the dev check script). */
  async explain(city: string, country: string | undefined): Promise<LookupReport> {
    const budget = new Budget(this.client);
    const reports: CandidateReport[] = [];
    const countryNames = country ? [normalizeText(country)] : [];

    // 1. Curated override: used as soon as it passes the hard checks.
    const curated = this.curated[destinationKey(city, country)];
    if (curated) {
      const infos = await this.imageInfo(budget, [curated]);
      const info = infos.get(curated);
      const image = info ? toDestinationImage(curated, info) : null;
      const report: CandidateReport = {
        file: curated,
        sources: ['curated'],
        reasons: image ? ['curated'] : [],
        rejected: image ? undefined : 'curated file failed the format, size or license check',
      };
      reports.push(report);
      if (image) {
        return { image, chosen: report, candidates: reports, names: [], requests: budget.used };
      }
    }

    // 2. The articles: Hebrew first (its English title via langlinks), then English.
    const he = await this.findPage(budget, 'he.wikipedia.org', city, country);
    let enTitle: string | undefined;
    if (he) enTitle = await this.langlink(budget, 'he.wikipedia.org', he.title, 'en');
    const en = enTitle
      ? await this.summaryPage(budget, 'en.wikipedia.org', enTitle)
      : await this.findPage(budget, 'en.wikipedia.org', city, country);

    // The English article's image list (and Hebrew title if we came from English).
    let pageImages: string[] = [];
    let heTitle = he?.title;
    const listWiki: WikimediaApiHost | undefined = en
      ? 'en.wikipedia.org'
      : he
        ? 'he.wikipedia.org'
        : undefined;
    const listTitle = en?.title ?? he?.title;
    if (listWiki && listTitle) {
      const result = await budget.get<PageQuery>(listWiki, '/w/api.php', {
        action: 'query',
        format: 'json',
        formatversion: '2',
        prop: listWiki === 'en.wikipedia.org' && !heTitle ? 'images|langlinks' : 'images',
        imlimit: '50',
        lllang: 'he',
        titles: listTitle,
      });
      const page = result?.query?.pages?.[0];
      pageImages = (page?.images ?? [])
        .map((image) => image.title?.replace(/^[^:]+:/, ''))
        .filter((name): name is string => !!name);
      heTitle ??= page?.langlinks?.find((link) => link.lang === 'he')?.title;
    }

    const names = cityNames(city, heTitle, en?.title);

    // 3. Candidates, each once, remembering every source it came from.
    const sources = new Map<string, CandidateSource[]>();
    const addCandidate = (file: string | undefined, source: CandidateSource) => {
      if (!file || !looksLikePhoto(file)) return;
      sources.set(file, [...(sources.get(file) ?? []), source]);
    };
    addCandidate(commonsFileFromUrl(he?.summary.originalimage?.source), 'he-lead');
    addCandidate(commonsFileFromUrl(en?.summary.originalimage?.source), 'en-lead');
    pageImages
      .filter((file) => looksLikePhoto(file) && !sources.has(file))
      .slice(0, MAX_PAGE_IMAGES)
      .forEach((file) => addCandidate(file, 'page'));

    // 4. Metadata for the article candidates, then Commons searches with what is left.
    const files = [...sources.keys()];
    const batches: string[][] = [];
    for (let i = 0; i < files.length; i += INFO_BATCH) batches.push(files.slice(i, i + INFO_BATCH));
    const searchName = en?.title ?? (/^[\p{Script=Latin}\s.'-]+$/u.test(city) ? city : undefined);
    const searchBase = searchName
      ?.replace(/\s*\(.*?\)\s*/g, ' ')
      .split(',')[0]
      .trim();
    const searches = searchBase ? [`${searchBase} skyline`, `${searchBase} cityscape`] : [];

    const infos = new Map<string, ImageInfo>();
    await mapLimit<() => Promise<void>, void>(
      [
        ...batches.map((batch) => async () => {
          for (const [file, info] of await this.imageInfo(budget, batch)) infos.set(file, info);
        }),
        ...searches.map((query) => async () => {
          for (const [file, info] of await this.searchCommons(budget, query)) {
            if (!looksLikePhoto(file)) continue;
            if (!sources.has(file)) sources.set(file, ['search']);
            else if (!sources.get(file)!.includes('search')) sources.get(file)!.push('search');
            if (!infos.has(file)) infos.set(file, info);
          }
        }),
      ],
      MAX_CONCURRENT,
      (task) => task(),
    );

    // 5. Hard checks, then scoring; the best score wins (ties: the earlier candidate).
    let best: { report: CandidateReport; image: DestinationImage; score: number } | undefined;
    for (const [file, fileSources] of sources) {
      const info = infos.get(file);
      const report: CandidateReport = { file, sources: fileSources, reasons: [] };
      reports.push(report);
      const image = info ? toDestinationImage(file, info) : null;
      if (!info || !image) {
        report.rejected = info ? 'format, size, orientation or license' : 'no Commons metadata';
        continue;
      }
      const meta = info.extmetadata ?? {};
      const score = scoreCandidate(
        {
          file,
          description: `${plainText(meta.ObjectName?.value)} ${plainText(meta.ImageDescription?.value, 1000)}`,
          categories: plainText(meta.Categories?.value, 2000)
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean),
          width: info.width ?? 0,
          height: info.height ?? 0,
          sources: fileSources,
        },
        names,
        countryNames,
      );
      report.score = score.score;
      report.reasons = score.reasons;
      if (score.rejected) {
        report.rejected = score.rejected;
        continue;
      }
      if (score.score < MIN_SCORE) {
        report.rejected = `score ${score.score} below ${MIN_SCORE}`;
        continue;
      }
      if (!best || score.score > best.score) best = { report, image, score: score.score };
    }

    if (budget.left <= 0)
      this.logger.debug('destination image lookup used its whole request budget');
    return {
      image: best?.image ?? null,
      chosen: best?.report,
      candidates: reports,
      names,
      requests: budget.used,
    };
  }

  /** The city's article: its title directly, else a title search for "city, country". */
  private async findPage(
    budget: Budget,
    wiki: WikimediaApiHost,
    city: string,
    country: string | undefined,
  ): Promise<{ title: string; summary: Summary } | null> {
    const direct = await this.summaryPage(budget, wiki, city);
    if (direct) return direct;

    const query = country ? `${city}, ${country}` : city;
    const search = await budget.get<SearchResult>(wiki, '/w/rest.php/v1/search/title', {
      q: query,
      limit: '3',
    });
    const hit = (search?.pages ?? []).find((page) => page.key ?? page.title);
    return hit ? this.summaryPage(budget, wiki, (hit.key ?? hit.title)!) : null;
  }

  /** A standard article's summary, or null (missing, disambiguation, budget spent). */
  private async summaryPage(
    budget: Budget,
    wiki: WikimediaApiHost,
    title: string,
  ): Promise<{ title: string; summary: Summary } | null> {
    try {
      const summary = await budget.get<Summary>(
        wiki,
        `/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
      );
      return summary && summary.type === 'standard'
        ? { title: summary.title ?? title, summary }
        : null;
    } catch (err) {
      if (err instanceof WikimediaNotFoundError) return null;
      throw err;
    }
  }

  /** The title of the same article in another language (langlinks). */
  private async langlink(
    budget: Budget,
    wiki: WikimediaApiHost,
    title: string,
    lang: string,
  ): Promise<string | undefined> {
    const result = await budget.get<PageQuery>(wiki, '/w/api.php', {
      action: 'query',
      format: 'json',
      formatversion: '2',
      prop: 'langlinks',
      lllang: lang,
      titles: title,
    });
    return result?.query?.pages?.[0]?.langlinks?.find((link) => link.lang === lang)?.title;
  }

  /** Commons imageinfo (with description and categories) for a few files, keyed by our file name. */
  private async imageInfo(budget: Budget, files: string[]): Promise<Map<string, ImageInfo>> {
    const out = new Map<string, ImageInfo>();
    if (files.length === 0) return out;
    const result = await budget.get<ImageInfoResult>('commons.wikimedia.org', '/w/api.php', {
      action: 'query',
      format: 'json',
      formatversion: '2',
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: String(THUMB_WIDTH),
      iiextmetadatafilter: EXTMETADATA_KEYS,
      titles: files.map((file) => `File:${file}`).join('|'),
    });
    // Commons normalizes titles (underscores to spaces); map them back to our names.
    const normalized = new Map(
      (result?.query?.normalized ?? []).map(({ from, to }) => [to, from] as const),
    );
    for (const page of result?.query?.pages ?? []) {
      const title = page.title ?? '';
      const ours = (normalized.get(title) ?? title).replace(/^File:/, '');
      const info = page.imageinfo?.[0];
      if (!page.missing && info) out.set(ours, info);
    }
    return out;
  }

  /** Commons file search (namespace 6) with imageinfo in the same request. */
  private async searchCommons(budget: Budget, query: string): Promise<Map<string, ImageInfo>> {
    const out = new Map<string, ImageInfo>();
    const result = await budget.get<ImageInfoResult>('commons.wikimedia.org', '/w/api.php', {
      action: 'query',
      format: 'json',
      formatversion: '2',
      generator: 'search',
      gsrsearch: `${query} filetype:bitmap`,
      gsrnamespace: '6',
      gsrlimit: String(SEARCH_LIMIT),
      prop: 'imageinfo',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: String(THUMB_WIDTH),
      iiextmetadatafilter: EXTMETADATA_KEYS,
    });
    const pages = [...(result?.query?.pages ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (page.title && info) out.set(page.title.replace(/^File:/, ''), info);
    }
    return out;
  }
}

/** A country-level choice is good enough only when it is curated or scored as scenic. */
export function isScenicChoice(report: LookupReport): boolean {
  if (!report.image || !report.chosen) return false;
  return report.chosen.reasons.some((reason) => reason === 'curated' || reason.includes('scenic:'));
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
export function plainText(html: unknown, max = 200): string {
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
    .slice(0, max);
}

/** An https image URL on a Wikimedia image host, or null. */
export function allowedImageUrl(value: unknown): string | null {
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

/** An https URL (on `host` when given), or null. */
export function httpsUrlOn(value: unknown, host?: string): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value, 'https://commons.wikimedia.org');
    if (url.protocol !== 'https:' || (host && url.host !== host)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** The hard checks (format, size, orientation, license, hosts) and the API answer. */
function toDestinationImage(file: string, info: ImageInfo): DestinationImage | null {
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
