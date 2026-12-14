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

/** Wikidata items with coordinates this close to the place (km). */
export const SEARCH_RADIUS_KM = 0.2;
/** A standard Wikimedia thumbnail width (about the 240px the timeline needs). */
export const PLACE_THUMB_WIDTH = 250;
/** Smaller originals are icons or crops, not photos of the place. */
const MIN_ORIGINAL_WIDTH = 320;
/** Matched items whose photos are checked (one Commons request). */
const MAX_CANDIDATES = 3;
const MAX_ROWS = 500;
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

type Binding = { value?: string; 'xml:lang'?: string };
type SparqlResult = {
  results?: { bindings?: Record<string, Binding | undefined>[] };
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

/** A Wikidata item near the place, with its P18 file, distance and labels. */
export type NearbyItem = { item: string; file: string; distanceKm: number; labels: string[] };

/** The SPARQL query: items within SEARCH_RADIUS_KM that have an image (P18), with labels. */
export function nearbyItemsQuery(lat: number, lng: number): string {
  const languages = LABEL_LANGUAGES.map((lang) => `"${lang}"`).join(', ');
  return `SELECT ?item ?image ?dist ?label WHERE {
  SERVICE wikibase:around {
    ?item wdt:P625 ?loc .
    bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral .
    bd:serviceParam wikibase:radius "${SEARCH_RADIUS_KM}" .
    bd:serviceParam wikibase:distance ?dist .
  }
  ?item wdt:P18 ?image .
  { ?item rdfs:label ?label } UNION { ?item skos:altLabel ?label }
  FILTER(LANG(?label) IN (${languages}))
} LIMIT ${MAX_ROWS}`;
}

/** "http://commons.wikimedia.org/wiki/Special:FilePath/Colosseo%202020.jpg" → "Colosseo 2020.jpg". */
export function fileFromP18(value: string | undefined): string | undefined {
  const match = value ? /\/Special:FilePath\/([^/?#]+)$/.exec(value) : null;
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]).replace(/_/g, ' ');
  } catch {
    return undefined;
  }
}

/** SPARQL rows grouped per item (one row per label). */
export function groupItems(result: SparqlResult): NearbyItem[] {
  const items = new Map<string, NearbyItem>();
  for (const row of result.results?.bindings ?? []) {
    const item = row.item?.value;
    const file = fileFromP18(row.image?.value);
    const label = row.label?.value;
    const distanceKm = Number(row.dist?.value);
    if (!item || !file || !label || !Number.isFinite(distanceKm)) continue;
    const entry = items.get(item) ?? { item, file, distanceKm, labels: [] };
    if (!entry.labels.includes(label)) entry.labels.push(label);
    items.set(item, entry);
  }
  return [...items.values()];
}

/**
 * The items whose label confidently names the place, and whose image is a photo (not a
 * logo, map, flag, SVG or coat of arms): best name match first, then the nearest.
 */
export function matchingItems(name: string, items: NearbyItem[]): NearbyItem[] {
  return items
    .map((item) => ({
      item,
      score: Math.max(0, ...item.labels.map((label) => nameMatchScore(name, label))),
    }))
    .filter(({ item, score }) => score >= NAME_MATCH_THRESHOLD && looksLikePhoto(item.file))
    .sort((a, b) => b.score - a.score || a.item.distanceKm - b.item.distanceKm)
    .map(({ item }) => item);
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
 * A place's photo from Wikidata / Commons, in two requests: the Wikidata items near the
 * place with an image (P18) and their labels, then Commons metadata (license, author,
 * a 250px thumbnail) for the best matches. Only the item's own P18 image is used.
 */
export class WikimediaPlacePhotoLookup extends PlacePhotoLookup {
  constructor(private readonly client: WikimediaClient) {
    super();
  }

  async find({ name, lat, lng }: PlacePhotoQuery): Promise<WikimediaPlacePhoto | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !name.trim()) return null;
    const result = await this.client.getJson<SparqlResult>('query.wikidata.org', '/sparql', {
      query: nearbyItemsQuery(lat, lng),
      format: 'json',
    });
    const candidates = matchingItems(name, groupItems(result)).slice(0, MAX_CANDIDATES);
    if (candidates.length === 0) return null;

    const files = [...new Set(candidates.map((candidate) => candidate.file))];
    const infos = await this.imageInfo(files);
    for (const file of files) {
      const info = infos.get(file);
      const photo = info ? toPlacePhoto(file, info) : null;
      if (photo) return photo;
    }
    return null;
  }

  private async imageInfo(files: string[]): Promise<Map<string, ImageInfo>> {
    const result = await this.client.getJson<ImageInfoResult>(
      'commons.wikimedia.org',
      '/w/api.php',
      {
        action: 'query',
        format: 'json',
        formatversion: '2',
        prop: 'imageinfo',
        iiprop: 'url|size|mime|extmetadata',
        iiurlwidth: String(PLACE_THUMB_WIDTH),
        iiextmetadatafilter: EXTMETADATA_KEYS,
        titles: files.map((file) => `File:${file}`).join('|'),
      },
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
