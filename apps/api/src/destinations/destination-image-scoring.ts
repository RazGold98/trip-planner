/**
 * Pure rules that decide whether a Commons photo shows the destination and how
 * good a "hero" photo it is. No network here: wikimedia-image.source.ts gathers the
 * candidates and their metadata, this file scores them.
 */

/** Where a candidate came from. Article lead images get a small bonus. */
export type CandidateSource = 'curated' | 'he-lead' | 'en-lead' | 'page' | 'search';

export type CandidateText = {
  /** File name without "File:". */
  file: string;
  /** Plain-text description (extmetadata ImageDescription / ObjectName). */
  description: string;
  /** Commons categories (extmetadata Categories, split on "|"). */
  categories: string[];
  width: number;
  height: number;
  sources: CandidateSource[];
};

export type Score = {
  score: number;
  reasons: string[];
  /** Set when the candidate must not be used, with the reason. */
  rejected?: string;
};

/** Lower case, no accents/niqqud, punctuation and "_" as spaces. Hebrew letters are kept. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['"`׳״’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Whole-word (or whole-phrase) match in normalized text. */
export function mentions(normalizedText: string, normalizedPhrase: string): boolean {
  if (!normalizedPhrase) return false;
  return ` ${normalizedText} `.includes(` ${normalizedPhrase} `);
}

/**
 * Other spellings of popular destinations (local names, common English forms). Keys and
 * values are compared after normalizeText. Extend when a city's photos use another name.
 */
const CITY_VARIANTS: Record<string, string[]> = {
  prague: ['praha', 'prag', 'פראג'],
  vienna: ['wien', 'וינה'],
  munich: ['munchen', 'muenchen', 'מינכן'],
  cologne: ['koln', 'koeln', 'קלן'],
  rome: ['roma', 'רומא'],
  milan: ['milano', 'מילאנו'],
  florence: ['firenze', 'פירנצה'],
  venice: ['venezia', 'ונציה'],
  naples: ['napoli', 'נאפולי'],
  lisbon: ['lisboa', 'ליסבון'],
  athens: ['athina', 'athens greece', 'אתונה'],
  copenhagen: ['kobenhavn', 'קופנהגן'],
  warsaw: ['warszawa', 'ורשה'],
  krakow: ['cracow', 'קרקוב'],
  brussels: ['bruxelles', 'brussel', 'בריסל'],
  'the hague': ['den haag', 'האג'],
  bucharest: ['bucuresti', 'בוקרשט'],
  belgrade: ['beograd', 'בלגרד'],
  moscow: ['moskva', 'מוסקבה'],
  'tel aviv': ['tel aviv yafo', 'tel aviv jaffa', 'תל אביב', 'תל אביב יפו'],
  jerusalem: ['ירושלים'],
  berlin: ['ברלין'],
  paris: ['פריז'],
  london: ['לונדון'],
  barcelona: ['ברצלונה'],
  madrid: ['מדריד'],
  amsterdam: ['אמסטרדם'],
  budapest: ['בודפשט'],
  'new york': ['new york city', 'nyc', 'manhattan', 'ניו יורק'],
};

/**
 * Well-known cities, used only to spot a photo of ANOTHER city (e.g. Brno in a Prague
 * search). Names that belong to the destination itself are ignored.
 */
const KNOWN_CITIES = [
  'brno',
  'ostrava',
  'plzen',
  'pilsen',
  'olomouc',
  'karlovy vary',
  'cesky krumlov',
  'bratislava',
  'vienna',
  'wien',
  'salzburg',
  'graz',
  'innsbruck',
  'linz',
  'budapest',
  'krakow',
  'warsaw',
  'warszawa',
  'wroclaw',
  'gdansk',
  'dresden',
  'leipzig',
  'munich',
  'munchen',
  'nuremberg',
  'nurnberg',
  'hamburg',
  'frankfurt',
  'cologne',
  'koln',
  'berlin',
  'potsdam',
  'stuttgart',
  'dusseldorf',
  'bonn',
  'zurich',
  'geneva',
  'basel',
  'bern',
  'lucerne',
  'milan',
  'milano',
  'turin',
  'torino',
  'venice',
  'venezia',
  'florence',
  'firenze',
  'pisa',
  'bologna',
  'verona',
  'naples',
  'napoli',
  'rome',
  'roma',
  'paris',
  'lyon',
  'marseille',
  'nice',
  'bordeaux',
  'strasbourg',
  'london',
  'manchester',
  'liverpool',
  'edinburgh',
  'glasgow',
  'dublin',
  'amsterdam',
  'rotterdam',
  'utrecht',
  'the hague',
  'antwerp',
  'brussels',
  'bruges',
  'ghent',
  'madrid',
  'barcelona',
  'seville',
  'sevilla',
  'valencia',
  'malaga',
  'granada',
  'bilbao',
  'lisbon',
  'lisboa',
  'porto',
  'athens',
  'thessaloniki',
  'istanbul',
  'ankara',
  'antalya',
  'izmir',
  'copenhagen',
  'oslo',
  'stockholm',
  'helsinki',
  'riga',
  'tallinn',
  'vilnius',
  'bucharest',
  'sofia',
  'belgrade',
  'zagreb',
  'split',
  'dubrovnik',
  'ljubljana',
  'jerusalem',
  'haifa',
  'eilat',
  'beersheba',
  'herzliya',
  'netanya',
  'ramat gan',
  'holon',
  'bat yam',
  'rishon lezion',
  'petah tikva',
  'ashdod',
  'nazareth',
  'tiberias',
  'acre',
  'akko',
  'tel aviv',
  'jaffa',
  'dubai',
  'abu dhabi',
  'cairo',
  'new york',
  'boston',
  'washington',
  'chicago',
  'los angeles',
  'san francisco',
  'miami',
  'toronto',
  'montreal',
  'vancouver',
  'tokyo',
  'kyoto',
  'osaka',
  'bangkok',
  'singapore',
  'hong kong',
  'beijing',
  'shanghai',
  'seoul',
  'sydney',
  'melbourne',
];

/** Signs of a good scenic "hero" photo of the place. */
const SCENIC = [
  'skyline',
  'panorama',
  'panoramic',
  'view',
  'views',
  'vista',
  'aerial',
  'cityscape',
  'old town',
  'old city',
  'downtown',
  'harbour',
  'harbor',
  'port',
  'bridge',
  'castle',
  'cathedral',
  'square',
  'landmark',
  'waterfront',
  'promenade',
  'beach',
  'river',
  'riverside',
  'palace',
  'fortress',
  'citadel',
  'tower',
  'from above',
  'at night',
  'sunset',
  'pohled',
  'blick',
  'vue',
  'veduta',
  'mirador',
];

/** People- or event-centred content: not a picture of the place. */
const NOT_SCENIC = [
  'parade',
  'pride',
  'protest',
  'protests',
  'demonstration',
  'demonstrators',
  'festival',
  'crowd',
  'crowds',
  'rally',
  'concert',
  'marathon',
  'election',
  'elections',
  'portrait',
  'interior',
  'inside',
  'logo',
  'carnival',
  'riot',
  'conference',
  'meeting',
  'ceremony',
  'wedding',
  'match',
  'football',
  'soccer',
  'people',
  'celebration',
  'exhibition',
  'museum interior',
  'performance',
  'parliament session',
];

const MINUS_PER_NEGATIVE = 6;
const PLUS_PER_SCENIC = 2;
const MAX_SCENIC_BONUS = 6;
const LEAD_BONUS = 2;
const TITLE_MATCH_BONUS = 2;
const WIDE_BONUS = 1;

/** Every name the destination may appear under in titles, descriptions and categories. */
export function cityNames(...names: (string | undefined)[]): string[] {
  const out = new Set<string>();
  const add = (name: string | undefined) => {
    const n = name ? normalizeText(name) : '';
    if (n.length >= 2) out.add(n);
  };
  for (const name of names) {
    if (!name) continue;
    // "Tel Aviv-Yafo" -> also "tel aviv"; "Lisbon (city)" -> "lisbon"; "Paris, France" -> "paris".
    const base = name.replace(/\s*\(.*?\)\s*/g, ' ').split(',')[0];
    add(base);
    for (const part of base.split(/\s*[-–]\s*/)) add(part);
  }
  for (const n of [...out]) {
    for (const [key, variants] of Object.entries(CITY_VARIANTS)) {
      const all = [key, ...variants].map(normalizeText);
      if (all.includes(n)) all.forEach((v) => out.add(v));
    }
  }
  return [...out];
}

let countryNameSet: Set<string> | undefined;

/** Normalized country names in English and Hebrew (from the runtime's ICU data). */
function isCountryName(place: string): boolean {
  if (!countryNameSet) {
    countryNameSet = new Set();
    const namers = ['en', 'he'].map(
      (locale) => new Intl.DisplayNames([locale], { type: 'region', fallback: 'none' }),
    );
    for (let a = 65; a <= 90; a++) {
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        for (const namer of namers) {
          let name: string | undefined;
          try {
            name = namer.of(code);
          } catch {
            name = undefined;
          }
          if (name && name !== code) countryNameSet.add(normalizeText(name));
        }
      }
    }
    ['czech republic', 'united states', 'usa', 'uk', 'england', 'scotland', 'holland'].forEach(
      (n) => countryNameSet!.add(n),
    );
  }
  return countryNameSet.has(place) || (/^the /.test(place) && countryNameSet.has(place.slice(4)));
}

/** "Buildings in Brno", "Views of Jerusalem" -> the place named after "in"/"of". */
function placesInCategories(categories: string[]): string[] {
  return categories
    .map((category) => /\b(?:in|of|from)\s+(.+)$/i.exec(category)?.[1])
    .filter((place): place is string => !!place)
    .map(normalizeText);
}

/**
 * Score one candidate. Rejected when it does not mention the destination, when it
 * clearly shows another place instead, or when its title is about people or an event.
 */
export function scoreCandidate(
  candidate: CandidateText,
  destinationNames: string[],
  countryNames: string[] = [],
): Score {
  const reasons: string[] = [];
  const title = normalizeText(candidate.file.replace(/\.[a-z0-9]+$/i, ''));
  const description = normalizeText(candidate.description);
  const categories = candidate.categories.map(normalizeText);
  const all = [title, description, ...categories].join(' | ');
  const isOurs = (text: string) => destinationNames.some((name) => mentions(text, name));
  const isDestinationName = (place: string) =>
    destinationNames.some(
      (name) => place === name || mentions(place, name) || mentions(name, place),
    );

  const curated = candidate.sources.includes('curated');
  const inTitle = isOurs(title);
  const inCategory = categories.some(isOurs);
  const inDescription = isOurs(description);

  // 1. Relevance: the destination must be named somewhere (curated files are trusted).
  if (!curated && !inTitle && !inCategory && !inDescription) {
    return { score: 0, reasons, rejected: 'does not mention the destination' };
  }

  // 2. Another city named instead: in the title, or "in/of <place>" categories that are
  //    not the destination (or its country), while our city is not in the title.
  const otherCity = KNOWN_CITIES.find(
    (city) =>
      !isDestinationName(city) &&
      (mentions(title, city) || categories.some((c) => mentions(c, city))),
  );
  const otherPlaces = placesInCategories(candidate.categories).filter(
    (place) =>
      !isDestinationName(place) &&
      !isCountryName(place) &&
      !countryNames.some((country) => place === country || mentions(place, country)) &&
      !isOurs(place),
  );
  const ourPlaces = placesInCategories(candidate.categories).filter((place) => isOurs(place));
  if (!curated && !inTitle && otherCity) {
    return { score: 0, reasons, rejected: `shows another city (${otherCity})` };
  }
  // Only when the city is named nowhere but the description: categories decide then.
  if (!curated && !inTitle && !inCategory && otherPlaces.length > 0 && ourPlaces.length === 0) {
    return { score: 0, reasons, rejected: `categorised under another place (${otherPlaces[0]})` };
  }

  // 3. People / events: reject when the title says so, otherwise a penalty.
  const negativeInTitle = NOT_SCENIC.find((word) => mentions(title, word));
  if (negativeInTitle && !curated) {
    return { score: 0, reasons, rejected: `people or event photo (${negativeInTitle})` };
  }
  let score = 0;
  const negatives = NOT_SCENIC.filter((word) => mentions(all, word));
  if (negatives.length > 0) {
    score -= MINUS_PER_NEGATIVE * negatives.length;
    reasons.push(`-${MINUS_PER_NEGATIVE * negatives.length} people/event: ${negatives.join(', ')}`);
  }

  // 4. Scenic content.
  const scenic = SCENIC.filter((word) => mentions(all, word));
  if (scenic.length > 0) {
    const bonus = Math.min(MAX_SCENIC_BONUS, PLUS_PER_SCENIC * scenic.length);
    score += bonus;
    reasons.push(`+${bonus} scenic: ${scenic.join(', ')}`);
  }

  // 5. Smaller signals.
  if (inTitle) {
    score += TITLE_MATCH_BONUS;
    reasons.push(`+${TITLE_MATCH_BONUS} destination in file name`);
  }
  if (candidate.sources.some((s) => s === 'he-lead' || s === 'en-lead')) {
    score += LEAD_BONUS;
    reasons.push(`+${LEAD_BONUS} article lead image`);
  }
  if (candidate.width >= 1920) {
    score += WIDE_BONUS;
    reasons.push(`+${WIDE_BONUS} at least 1920px wide`);
  }
  if (curated) {
    score += 100;
    reasons.push('+100 curated');
  }
  return { score, reasons };
}
