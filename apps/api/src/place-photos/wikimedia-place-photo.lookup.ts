import { WikimediaClient } from '../destinations/wikimedia.client';
import {
  allowedImageUrl,
  httpsUrlOn,
  isFreeLicense,
  looksLikePhoto,
  plainText,
} from '../destinations/wikimedia-image.source';
import { nameMatchScore, NAME_MATCH_THRESHOLD } from './place-name-match';
import {
  PlacePhotoLookup,
  type PlacePhotoQuery,
  type WikimediaPlacePhoto,
} from './place-photo.types';

/** Wikidata items with coordinates this close to the place (meters). */
export const SEARCH_RADIUS_M = 200;
/** Nearest items whose names are read (one wbgetentities request takes at most 50). */
export const MAX_NEARBY_ITEMS = 50;
/** A standard Wikimedia thumbnail width (about the 240px the timeline needs). */
export const PLACE_THUMB_WIDTH = 250;
/** Smaller originals are icons or crops, not photos of the place. */
const MIN_ORIGINAL_WIDTH = 320;
/** Matched items whose image (P18) is read and checked. */
const MAX_CANDIDATES = 3;
/** Labels compared with the Google name: English, "mul" and the common local languages. */
export const LABEL_LANGUAGES = [
  'en',
  'mul',
  'it',
  'fr',
  'es',
  'de',
  'pt',
  'nl',
  'ca',
  'cs',
  'pl',
  'hu',
  'ro',
  'hr',
  'sv',
  'da',
  'nb',
  'fi',
  'el',
  'tr',
  'he',
  'ja',
  'zh',
  'ru',
];
const RASTER_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const EXTMETADATA_KEYS = 'Artist|Credit|LicenseShortName|LicenseUrl|License|UsageTerms';

type GeoSearchResult = { query?: { geosearch?: { title?: string; dist?: number }[] } };
type Term = { value?: string };
type EntitiesResult = {
  entities?: Record<string, { labels?: Record<string, Term>; aliases?: Record<string, Term[]> }>;
};
type ClaimsResult = {
  claims?: { P18?: { mainsnak?: { datavalue?: { value?: unknown } } }[] };
};
type ImageInfo = {
  thumburl?: string;
  thumbwidth?: number;
  thumbheight?: number;
  width?: number;
  mime?: string;
  descriptionurl?: string;
  extmetadata?: Record<string, { value?: unknown } | undefined>;
};
type ImageInfoResult = {
  query?: {
    normalized?: { from: string; to: string }[];
    pages?: { title?: string; missing?: boolean; imageinfo?: ImageInfo[] }[];
  };
};

/** A Wikidata item near the place: its id, distance and names (labels and aliases). */
export type NearbyItem = { id: string; distanceM: number; labels: string[] };

export type LookupReport = {
  photo: WikimediaPlacePhoto | null;
  /** The item whose photo was used, and its P18 file. */
  item?: NearbyItem & { file: string };
  /** Every item near the place. */
  nearby: NearbyItem[];
};

/** GeoSearch results to items (Wikidata ids only, nearest first). */
export function nearbyItems(result: GeoSearchResult): NearbyItem[] {
  const items = new Map<string, NearbyItem>();
  for (const hit of result.query?.geosearch ?? []) {
    const id = hit.title;
    if (!id || !/^Q\d+$/.test(id) || typeof hit.dist !== 'number' || items.has(id)) continue;
    items.set(id, { id, distanceM: hit.dist, labels: [] });
  }
  return [...items.values()].sort((a, b) => a.distanceM - b.distanceM);
}

/** The labels and aliases (LABEL_LANGUAGES) of each item, from wbgetentities. */
export function addLabels(items: NearbyItem[], result: EntitiesResult): NearbyItem[] {
  return items.map((item) => {
    const entity = result.entities?.[item.id];
    const terms = [
      ...Object.values(entity?.labels ?? {}),
      ...Object.values(entity?.aliases ?? {}).flat(),
    ];
    const labels = [...new Set(terms.map((term) => term.value).filter((v): v is string => !!v))];
    return { ...item, labels };
  });
}

/** The items whose name confidently is the place: best name match first, then the nearest. */
export function matchingItems(name: string, items: NearbyItem[]): NearbyItem[] {
  return items
    .map((item) => ({
      item,
      score: Math.max(0, ...item.labels.map((label) => nameMatchScore(name, label))),
    }))
    .filter(({ score }) => score >= NAME_MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score || a.item.distanceM - b.item.distanceM)
    .map(({ item }) => item);
}

/** The item's own image (P18), when it looks like a photo (not a logo, map, flag or SVG). */
export function p18File(result: ClaimsResult): string | undefined {
  const value = result.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  if (typeof value !== 'string') return undefined;
  const file = value.replace(/_/g, ' ');
  return looksLikePhoto(file) ? file : undefined;
}

/** The hard checks (format, size, license, hosts) and the stored shape; null when one fails. */
export function toPlacePhoto(file: string, info: ImageInfo): WikimediaPlacePhoto | null {
  if (!info.mime || !RASTER_MIMES.has(info.mime)) return null;
  if ((info.width ?? 0) < MIN_ORIGINAL_WIDTH) return null;
  const meta = info.extmetadata ?? {};
  const licenseId = plainText(meta.License?.value);
  const licenseName = plainText(meta.LicenseShortName?.value) || plainText(meta.UsageTerms?.value);
  if (!isFreeLicense(licenseId, licenseName)) return null;
  const thumbUrl = allowedImageUrl(info.thumburl);
  const filePageUrl = httpsUrlOn(info.descriptionurl, 'commons.wikimedia.org');
  if (!thumbUrl || !filePageUrl || !info.thumbwidth || !info.thumbheight) return null;
  return {
    fileTitle: file,
    thumbUrl,
    width: info.thumbwidth,
    height: info.thumbheight,
    author: plainText(meta.Artist?.value) || plainText(meta.Credit?.value) || 'Wikimedia Commons',
    license: licenseName || licenseId,
    licenseUrl: httpsUrlOn(meta.LicenseUrl?.value) ?? null,
    filePageUrl,
  };
}

/**
 * A place's photo from Wikidata / Commons, with the regular APIs only (the SPARQL query
 * service was too slow for dense areas): the Wikidata items within 200 m (GeoSearch),
 * their labels and aliases, the image (P18) of the best name matches, then Commons
 * metadata (license, author, a 250px thumbnail). Only the item's own P18 image is used.
 */
export class WikimediaPlacePhotoLookup extends PlacePhotoLookup {
  constructor(private readonly client: WikimediaClient) {
    super();
  }

  async find(query: PlacePhotoQuery): Promise<WikimediaPlacePhoto | null> {
    return (await this.findWithReport(query)).photo;
  }

  /** find(), plus the nearby items and the one whose photo was used (for the check script). */
  async findWithReport({ name, lat, lng }: PlacePhotoQuery): Promise<LookupReport> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !name.trim()) {
      return { photo: null, nearby: [] };
    }
    const found = nearbyItems(
      await this.wikidata<GeoSearchResult>({
        action: 'query',
        list: 'geosearch',
        gscoord: `${lat}|${lng}`,
        gsradius: String(SEARCH_RADIUS_M),
        gslimit: String(MAX_NEARBY_ITEMS),
      }),
    );
    if (found.length === 0) return { photo: null, nearby: [] };
    const nearby = addLabels(
      found,
      await this.wikidata<EntitiesResult>({
        action: 'wbgetentities',
        ids: found.map((item) => item.id).join('|'),
        props: 'labels|aliases',
        languages: LABEL_LANGUAGES.join('|'),
      }),
    );
    const candidates = matchingItems(name, nearby).slice(0, MAX_CANDIDATES);
    if (candidates.length === 0) return { photo: null, nearby };

    const files = await Promise.all(
      candidates.map(async (item) =>
        p18File(
          await this.wikidata<ClaimsResult>({
            action: 'wbgetclaims',
            entity: item.id,
            property: 'P18',
          }),
        ),
      ),
    );
    const withFiles = candidates.flatMap((item, i) =>
      files[i] ? [{ ...item, file: files[i] }] : [],
    );
    if (withFiles.length === 0) return { photo: null, nearby };

    const infos = await this.imageInfo([...new Set(withFiles.map((item) => item.file))]);
    for (const item of withFiles) {
      const info = infos.get(item.file);
      const photo = info ? toPlacePhoto(item.file, info) : null;
      if (photo) return { photo, item, nearby };
    }
    return { photo: null, nearby };
  }

  private async wikidata<T>(query: Record<string, string>): Promise<T> {
    return answerOrThrow(
      await this.client.getJson<T>('www.wikidata.org', '/w/api.php', {
        format: 'json',
        formatversion: '2',
        ...query,
      }),
    );
  }

  private async imageInfo(files: string[]): Promise<Map<string, ImageInfo>> {
    const result = answerOrThrow(
      await this.client.getJson<ImageInfoResult>('commons.wikimedia.org', '/w/api.php', {
        action: 'query',
        format: 'json',
        formatversion: '2',
        prop: 'imageinfo',
        iiprop: 'url|size|mime|extmetadata',
        iiurlwidth: String(PLACE_THUMB_WIDTH),
        iiextmetadatafilter: EXTMETADATA_KEYS,
        titles: files.map((file) => `File:${file}`).join('|'),
      }),
    );
    // Commons normalizes titles (underscores to spaces); map them back to our names.
    const normalized = new Map(
      (result.query?.normalized ?? []).map(({ from, to }) => [to, from] as const),
    );
    const out = new Map<string, ImageInfo>();
    for (const page of result.query?.pages ?? []) {
      const title = page.title ?? '';
      const ours = (normalized.get(title) ?? title).replace(/^File:/, '');
      const info = page.imageinfo?.[0];
      if (!page.missing && info) out.set(ours, info);
    }
    return out;
  }
}

export class WikimediaApiError extends Error {
  name = 'WikimediaApiError';
}

/**
 * An API error comes back as 200 with { error } (rate limit, lag...): a failure to try
 * again later, never "no photo".
 */
export function answerOrThrow<T>(result: T): T {
  if (!result || typeof result !== 'object') throw new WikimediaApiError('no answer');
  if ('error' in result) {
    const code = (result as { error?: { code?: unknown } }).error?.code;
    throw new WikimediaApiError(typeof code === 'string' ? code.slice(0, 40) : 'error');
  }
  return result;
}
