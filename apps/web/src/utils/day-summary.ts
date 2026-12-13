/**
 * The schedule panel's day overview and timeline phases, built only from the day's real
 * content (categories, blocks, times, the day's place in the trip). Pure: no React, no
 * network, the same input always gives the same text.
 */
import { interestGroups } from '../i18n/trip-labels.ts';
import type { BlockType } from './blocks.ts';

/** One entry of the day, as the summary needs it (a place without data has no category). */
export type SummaryEntry =
  | { kind: 'place'; category?: string; time?: string }
  | { kind: 'block'; blockType: BlockType; time?: string };

export type DaySummaryInput = {
  /** The day's entries in their order. */
  entries: readonly SummaryEntry[];
  dayIndex: number;
  dayCount: number;
};

export type DaySummary = {
  title: string;
  description: string;
  /** Places only (blocks are not stops). */
  stops: number;
  /** "09:30–19:00" when the first and the last entry both have a time. */
  span?: string;
  /** "2 אטרקציות · מסעדה" when the day mixes at least two kinds. */
  mix?: string;
};

export const DAY_SUMMARY_TEXTS = {
  emptyTitle: 'יום פתוח',
  emptyDescription: 'עוד אין תחנות. הוסיפו מקומות מהבנק או גררו אותם לכאן.',
  arrivalTitle: 'נחיתה ושיטוט ראשון',
  arrivalQuietTitle: 'נחיתה והתמקמות',
  arrivalDescription: 'נוחתים, מתמקמים ויוצאים להכיר את העיר.',
  arrivalQuietDescription: 'נוחתים ומתמקמים בעיר בקצב שלכם.',
  lastMorningTitle: 'בוקר אחרון בעיר',
  lastDayTitle: 'יום אחרון בעיר',
  lastDescription: 'עוד כמה תחנות אחרונות לפני שנפרדים מהעיר.',
  restTitle: 'יום של מנוחה',
  restDescription: 'יום רגוע בלי תוכניות קבועות.',
  mixedTitle: 'יום של גילוי העיר',
  foodTitle: 'יום של טעמים',
  planPrefix: 'בתוכנית:',
  restPhrase: 'זמן למנוחה',
} as const;

/** Day phases on the timeline (only for days with 4+ timed entries). */
export type DayPhase = 'morning' | 'noon' | 'afternoon' | 'evening';

export const PHASE_LABELS: Record<DayPhase, string> = {
  morning: 'בוקר',
  noon: 'צהריים',
  afternoon: 'אחר הצהריים',
  evening: 'ערב',
};

/** Phases appear only from this many timed entries. */
export const PHASES_FROM = 4;

const GROUP_BY_INTEREST = new Map(
  interestGroups.flatMap((group) => group.interests.map((interest) => [interest, group.key])),
);

/** The color/icon group of a category: sights, outdoors, food, nightlife or other. */
export function categoryGroup(category: string | undefined): string {
  return (category && GROUP_BY_INTEREST.get(category)) || 'other';
}

/**
 * Theme titles, by the day's activities (meals are left out: nearly every day has them).
 * A theme needs at least half of the activities; the largest share wins, ties by order.
 */
const THEMES: { title: string; categories: readonly string[] }[] = [
  { title: 'יום של חוף וים', categories: ['beaches', 'water_sports'] },
  { title: 'יום בטבע ובנופים', categories: ['nature', 'hiking', 'scenic_views'] },
  { title: 'בין הסמטאות והטעמים', categories: ['local_markets', 'street_food'] },
  { title: 'יום של מוזיאונים ואמנות', categories: ['museums', 'art_galleries'] },
  { title: 'בעקבות ההיסטוריה', categories: ['history_sites', 'architecture'] },
  {
    title: 'יום שנגמר בלילה',
    categories: [
      'nightlife',
      'clubs',
      'bars_and_cocktails',
      'live_music',
      'casinos',
      'craft_beer_and_pubs',
    ],
  },
  { title: 'יום של קניות', categories: ['shopping'] },
  { title: 'יום של פינוק', categories: ['spa_and_wellness'] },
  { title: 'יום של כיף ושעשועים', categories: ['theme_parks', 'sports_events'] },
];

/** What the day offers, by group, in a short phrase (the description's parts). */
const GROUP_PHRASES: Record<string, string> = {
  sights: 'אתרים ותרבות',
  outdoors: 'טבע ונופים',
  food: 'אוכל טוב',
  nightlife: 'ערב בחוץ',
  other: 'זמן לעצמכם',
};

/** The kinds counted in the stats row, singular and plural. */
type Kind = 'attraction' | 'restaurant' | 'cafe' | 'night';
const KIND_WORDS: Record<Kind, [one: string, many: string]> = {
  attraction: ['אטרקציה', 'אטרקציות'],
  restaurant: ['מסעדה', 'מסעדות'],
  cafe: ['בית קפה', 'בתי קפה'],
  night: ['בילוי ערב', 'בילויי ערב'],
};
const KIND_ORDER: Kind[] = ['attraction', 'restaurant', 'cafe', 'night'];

function kindOf(category: string | undefined): Kind {
  if (category === 'restaurants' || category === 'street_food') return 'restaurant';
  if (category === 'coffee_and_cafes') return 'cafe';
  if (['wine_tasting', 'craft_beer_and_pubs'].includes(category ?? '')) return 'night';
  if (categoryGroup(category) === 'nightlife') return 'night';
  return 'attraction';
}

/** "a", "a וb", "a, b וc" */
function joinHebrew(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} ו${parts[parts.length - 1]}`;
}

/** "תחנה אחת" / "3 תחנות" */
export function stopsText(count: number): string {
  return count === 1 ? 'תחנה אחת' : `${count} תחנות`;
}

const MEALS = new Set(['restaurants', 'street_food', 'coffee_and_cafes']);

function themeTitle(categories: readonly (string | undefined)[]): string | undefined {
  const activities = categories.filter((category) => !category || !MEALS.has(category));
  if (activities.length === 0) return DAY_SUMMARY_TEXTS.foodTitle;
  let best: { title: string; count: number } | undefined;
  for (const theme of THEMES) {
    const count = activities.filter((c) => c && theme.categories.includes(c)).length;
    if (count > 0 && count * 2 >= activities.length && (!best || count > best.count)) {
      best = { title: theme.title, count };
    }
  }
  return best?.title;
}

function planDescription(categories: readonly (string | undefined)[], hasRest: boolean): string {
  const groups: string[] = [];
  // A place still loading has no category yet: it adds nothing to the sentence.
  for (const category of categories) {
    if (!category) continue;
    const group = categoryGroup(category);
    if (!groups.includes(group)) groups.push(group);
  }
  const phrases = groups.map((group) => GROUP_PHRASES[group] ?? GROUP_PHRASES.other);
  if (hasRest) phrases.push(DAY_SUMMARY_TEXTS.restPhrase);
  return `${DAY_SUMMARY_TEXTS.planPrefix} ${joinHebrew(phrases.slice(0, 4))}.`;
}

function statsMix(categories: readonly (string | undefined)[]): string | undefined {
  const counts = new Map<Kind, number>();
  for (const category of categories) {
    if (!category) continue;
    const kind = kindOf(category);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if (counts.size < 2) return undefined;
  return KIND_ORDER.filter((kind) => counts.has(kind))
    .slice(0, 3)
    .map((kind) => {
      const count = counts.get(kind) ?? 0;
      const [one, many] = KIND_WORDS[kind];
      return count === 1 ? one : `${count} ${many}`;
    })
    .join(' · ');
}

/** The overview of one day: title, one sentence and the stats from real data. */
export function daySummary({ entries, dayIndex, dayCount }: DaySummaryInput): DaySummary {
  const places = entries.filter((entry) => entry.kind === 'place');
  const categories = places.map((entry) => entry.category);
  const blocks = entries.flatMap((entry) => (entry.kind === 'block' ? [entry.blockType] : []));
  const stops = places.length;
  const first = entries[0]?.time;
  const last = entries[entries.length - 1]?.time;
  const span =
    entries.length > 1 && first && last && first !== last ? `${first}–${last}` : undefined;
  const base = { stops, span, mix: statsMix(categories) };

  if (entries.length === 0) {
    return {
      title: DAY_SUMMARY_TEXTS.emptyTitle,
      description: DAY_SUMMARY_TEXTS.emptyDescription,
      stops: 0,
    };
  }
  if (blocks.includes('AIRPORT_ARRIVAL')) {
    return stops > 0
      ? {
          ...base,
          title: DAY_SUMMARY_TEXTS.arrivalTitle,
          description: DAY_SUMMARY_TEXTS.arrivalDescription,
        }
      : {
          ...base,
          title: DAY_SUMMARY_TEXTS.arrivalQuietTitle,
          description: DAY_SUMMARY_TEXTS.arrivalQuietDescription,
        };
  }
  if (stops === 0) {
    return {
      ...base,
      title: DAY_SUMMARY_TEXTS.restTitle,
      description: DAY_SUMMARY_TEXTS.restDescription,
    };
  }
  if (dayCount > 1 && dayIndex === dayCount - 1) {
    return {
      ...base,
      title: stops <= 2 ? DAY_SUMMARY_TEXTS.lastMorningTitle : DAY_SUMMARY_TEXTS.lastDayTitle,
      description: DAY_SUMMARY_TEXTS.lastDescription,
    };
  }
  const hasRest = blocks.includes('REST') || blocks.includes('NAP');
  return {
    ...base,
    title: themeTitle(categories) ?? DAY_SUMMARY_TEXTS.mixedTitle,
    description: planDescription(categories, hasRest),
  };
}

/* ---------- Dates ---------- */

const WEEKDAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = [
  'בינואר',
  'בפברואר',
  'במרץ',
  'באפריל',
  'במאי',
  'ביוני',
  'ביולי',
  'באוגוסט',
  'בספטמבר',
  'באוקטובר',
  'בנובמבר',
  'בדצמבר',
];

/** "יום שלישי · 29 בדצמבר" for a "YYYY-MM-DD" day (calendar date, no time zone). */
export function fullDayDate(iso: string): string {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return iso;
  return `יום ${WEEKDAYS[date.getUTCDay()]} · ${day} ${MONTHS[month - 1]}`;
}

/* ---------- Phases ---------- */

/** The phase of an "HH:mm" time: < 12 morning, 12–15 noon, 15–18 afternoon, else evening. */
export function phaseOf(time: string): DayPhase {
  const hour = Number(time.slice(0, 2));
  if (hour < 12) return 'morning';
  if (hour < 15) return 'noon';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/**
 * Where a phase label starts: entry index -> phase, at the first timed entry of each new
 * phase. Empty when the day has fewer than 4 timed entries.
 */
export function phaseStarts(entries: readonly { time?: string }[]): Map<number, DayPhase> {
  const starts = new Map<number, DayPhase>();
  if (entries.filter((entry) => entry.time).length < PHASES_FROM) return starts;
  let current: DayPhase | undefined;
  entries.forEach((entry, index) => {
    if (!entry.time) return;
    const phase = phaseOf(entry.time);
    if (phase !== current) starts.set(index, phase);
    current = phase;
  });
  return starts;
}
