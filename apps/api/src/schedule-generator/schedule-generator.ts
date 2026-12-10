import type { HoursPeriod } from '../places/place-details.service';
import { haversineMeters, type LatLng } from '../places/geo';
import { MAX_ITEMS_PER_DAY, MAX_SCHEDULE_ITEMS } from '../schedule/dto/save-schedule.dto';
import type { BlockType } from '../schedule/schedule.schema';
import { checkOpeningHours, parseTime, weekdayOf } from '../telegram-agent/opening-hours';
import type { TripInterest } from '../trips/trip-options';

/**
 * "בנה לי לוז": a full schedule from the trip's bank, deterministic for a given seed (no
 * LLM, no network). Pure: the caller loads the places and saves nothing.
 */

export const DEFAULT_ARRIVAL_TIME = '12:00';
export const DEFAULT_DEPARTURE_TIME = '18:00';
/** First day: no activity starts earlier than this after landing (travel and settling in). */
export const ARRIVAL_SETTLE_MINUTES = 150;
/** First day: the late lunch only when it starts before this time. */
export const LATE_LUNCH_LATEST = 16 * 60;
/** First day: the late lunch not earlier than the usual lunch. */
export const LUNCH_EARLIEST = 13 * 60 + 30;
/** Landing at or after this time is a late arrival: only dinner (and maybe the evening). */
export const LATE_ARRIVAL = 18 * 60;
/** Late arrival: dinner not before 20:00, and only when it starts by 23:00. */
export const DINNER_EARLIEST = 20 * 60;
export const LATE_SLOT_LATEST = 23 * 60;
/** Two rest-type blocks (REST / NAP) are never closer than this, on any day. */
export const REST_SPACING_MINUTES = 180;
/** Last day: places end at least this long before the flight. */
export const DEPARTURE_GAP_MINUTES = 240;
/** Last day: the "יציאה לשדה" block, this long before the flight. */
export const LEAVE_FOR_AIRPORT_MINUTES = 180;
export const LEAVE_FOR_AIRPORT_TITLE = 'יציאה לשדה';
/**
 * First day with a landing time: the "נסיעה למלון והתמקמות" block (a CUSTOM block, like
 * "יציאה לשדה"), this long after landing. It takes the place of a rest: no REST or NAP on
 * the first day then.
 */
export const TRAVEL_TO_HOTEL_MINUTES = 30;
export const TRAVEL_TO_HOTEL_TITLE = 'נסיעה למלון והתמקמות';
/**
 * First day without a landing time (the default 12:00 is assumed): the REST block, this
 * long after landing, as before. A late arrival rests sooner.
 */
export const REST_AFTER_ARRIVAL_MINUTES = 60;
export const LATE_REST_AFTER_ARRIVAL_MINUTES = 45;
/** Closeness weight: exp(-distance / this). */
export const HOP_DECAY_METERS = 800;
/** The first place of a day is near the hotel, with a softer decay (more variety). */
export const FIRST_HOP_DECAY_METERS = 1500;
/** Farther hops are skipped while a closer candidate exists. */
export const MAX_HOP_METERS = 3000;
/** Weight factors. */
export const INTEREST_BOOST = 1.6;
export const EXCLUDED_FACTOR = 0.15;

/** The place groups of the day template, by our categories. */
export type SlotGroup = 'cafe' | 'lunch' | 'afternoon' | 'dinner' | 'evening';

export const GROUP_CATEGORIES: Readonly<Record<SlotGroup, readonly TripInterest[]>> = {
  cafe: ['coffee_and_cafes'],
  lunch: ['street_food', 'restaurants'],
  afternoon: [
    'coffee_and_cafes',
    'wine_tasting',
    'craft_beer_and_pubs',
    'spa_and_wellness',
    'museums',
    'history_sites',
    'architecture',
    'art_galleries',
    'local_markets',
    'nature',
    'hiking',
    'beaches',
    'water_sports',
    'scenic_views',
    'shopping',
    'theme_parks',
    'sports_events',
    'photography',
  ],
  dinner: ['restaurants'],
  evening: [
    'bars_and_cocktails',
    'live_music',
    'nightlife',
    'clubs',
    'craft_beer_and_pubs',
    'casinos',
  ],
};

/** When a group has no candidate, the closest groups to borrow from (in order). */
export const BORROW_ORDER: Readonly<Record<SlotGroup, readonly SlotGroup[]>> = {
  cafe: ['afternoon'],
  lunch: ['dinner', 'cafe'],
  afternoon: ['cafe', 'evening'],
  dinner: ['lunch'],
  evening: ['afternoon'],
};

type TemplateSlot =
  | { key: SlotGroup; kind: 'place'; time: string; minutes: number }
  | { key: 'nap'; kind: 'block'; blockType: 'NAP'; time: string; minutes: number };

/** A normal day, in time order. */
export const DAY_TEMPLATE: readonly TemplateSlot[] = [
  { key: 'cafe', kind: 'place', time: '09:30', minutes: 60 },
  { key: 'lunch', kind: 'place', time: '13:30', minutes: 75 },
  { key: 'nap', kind: 'block', blockType: 'NAP', time: '15:30', minutes: 90 },
  { key: 'afternoon', kind: 'place', time: '17:00', minutes: 90 },
  { key: 'dinner', kind: 'place', time: '20:00', minutes: 90 },
  { key: 'evening', kind: 'place', time: '22:00', minutes: 90 },
];

/** When the trip is too long for the item limit, these slots go first (on every day). */
const DROP_ORDER: readonly TemplateSlot['key'][] = ['evening', 'nap', 'cafe', 'afternoon'];

export type GeneratorPlace = {
  id: string;
  category: TripInterest;
  lat: number;
  lng: number;
  rating?: number;
  /** Google regular opening hours, when the server already has them (else unknown). */
  periods?: readonly HoursPeriod[];
};

export type GeneratorInput = {
  /** "YYYY-MM-DD" per trip day, in order (index = dayIndex). */
  dates: readonly string[];
  arrivalTime?: string | null;
  departureTime?: string | null;
  hotel: LatLng;
  places: readonly GeneratorPlace[];
  interests: readonly TripInterest[];
  seed: number;
  /** Places in the current schedule: still allowed, but much less likely. */
  excludePlaceIds?: readonly string[];
};

export type GeneratedItem =
  | {
      itemId: string;
      kind: 'place';
      placeId: string;
      dayIndex: number;
      order: number;
      time: string;
    }
  | {
      itemId: string;
      kind: 'block';
      blockType: BlockType;
      title?: string;
      dayIndex: number;
      order: number;
      time: string;
    };

/** An item before its id and order (per member of the union). */
type ItemDraft = GeneratedItem extends infer T
  ? T extends GeneratedItem
    ? Omit<T, 'itemId' | 'order'>
    : never
  : never;

export type GeneratorStats = {
  /** Place slots that got a place. */
  filled: number;
  /** Of those, filled from a neighboring group (e.g. lunch from the dinner places). */
  borrowed: number;
  /** Place slots left empty: no place fit (none left, or all closed then). */
  skipped: number;
  /** Slots dropped so the schedule stays within the item limits (long trips). */
  droppedForLimit: number;
  /** Some candidate had known opening hours (they were checked). */
  hoursChecked: boolean;
  /** Candidates with known opening hours. */
  placesWithHours: number;
  /** Times a candidate was left out of a slot because it was closed (or closing) then. */
  closedSkips: number;
  candidates: number;
};

export type GeneratorResult = { items: GeneratedItem[]; stats: GeneratorStats };

/** mulberry32: a small seeded generator, numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A version-4 UUID from the seeded generator (so the result is fully reproducible). */
function seededUuid(random: () => number): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(random() * 16).toString(16));
  hex[12] = '4';
  hex[16] = '89ab'[Math.floor(random() * 4)];
  const s = hex.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

const MINUTES_IN_DAY = 24 * 60;

function toTime(minutes: number): string {
  const clamped = Math.max(0, Math.min(MINUTES_IN_DAY - 1, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

const minutesOf = (time: string | null | undefined, fallback: string): number =>
  parseTime(time ?? '') ?? (parseTime(fallback) as number);

/** Rating factor: unrated is neutral (1); 4.0 is 1, 4.5 is 1.4, 3.5 is 0.6 (never below 0.3). */
export function ratingFactor(rating: number | undefined): number {
  if (rating === undefined || !Number.isFinite(rating)) return 1;
  return Math.max(0.3, 1 + (rating - 4) * 0.8);
}

const templateSlot = (key: TemplateSlot['key']) =>
  DAY_TEMPLATE.find((slot) => slot.key === key) as TemplateSlot;

/**
 * The arrival day's slots (no nap: the block after landing takes its place; no breakfast):
 * - normal arrival: a late lunch at the later of 13:30 and landing + 2:30 (only before
 *   16:00), then the afternoon, dinner and evening slots that start after landing + 2:30;
 * - late arrival (18:00 or later): only dinner, not before landing + 2:30, and the evening
 *   slot when it still fits after dinner.
 */
export function arrivalDaySlots(arrival: number): TemplateSlot[] {
  const settled = arrival + ARRIVAL_SETTLE_MINUTES;
  if (arrival >= LATE_ARRIVAL) {
    const dinnerStart = Math.max(DINNER_EARLIEST, settled);
    if (dinnerStart > LATE_SLOT_LATEST) return [];
    const dinner = templateSlot('dinner');
    const slots: TemplateSlot[] = [{ ...dinner, time: toTime(dinnerStart) } as TemplateSlot];
    const eveningStart = Math.max(
      parseTime(templateSlot('evening').time) as number,
      dinnerStart + dinner.minutes,
    );
    if (eveningStart <= LATE_SLOT_LATEST) {
      slots.push({ ...templateSlot('evening'), time: toTime(eveningStart) } as TemplateSlot);
    }
    return slots;
  }
  const slots: TemplateSlot[] = [];
  const lunchStart = Math.max(LUNCH_EARLIEST, settled);
  if (lunchStart < LATE_LUNCH_LATEST) {
    slots.push({ ...templateSlot('lunch'), time: toTime(lunchStart) } as TemplateSlot);
  }
  for (const key of ['afternoon', 'dinner', 'evening'] as const) {
    const slot = templateSlot(key);
    if ((parseTime(slot.time) as number) >= settled) slots.push(slot);
  }
  return slots;
}

/**
 * The slots for one day after the first/last day rules: the arrival day has its own
 * slots (arrivalDaySlots); a last day keeps only slots that end 4 hours before the flight
 * (a one-day trip both).
 */
export function slotsForDay(
  isFirst: boolean,
  isLast: boolean,
  arrival: number,
  departure: number,
): TemplateSlot[] {
  const day = isFirst ? arrivalDaySlots(arrival) : [...DAY_TEMPLATE];
  return day.filter((slot) => {
    const start = parseTime(slot.time) as number;
    return !isLast || start + slot.minutes <= departure - DEPARTURE_GAP_MINUTES;
  });
}

/** Drops NAP slots that would start within 3 hours of another rest-type block. */
export function spaceRestBlocks(slots: readonly TemplateSlot[], restMinutes: readonly number[]) {
  const kept: TemplateSlot[] = [];
  const rests = [...restMinutes];
  for (const slot of slots) {
    if (slot.key === 'nap') {
      const start = parseTime(slot.time) as number;
      if (rests.some((rest) => Math.abs(rest - start) < REST_SPACING_MINUTES)) continue;
      rests.push(start);
    }
    kept.push(slot);
  }
  return kept;
}

/** Seeded weighted pick (index), or -1 for an empty list. */
function pickWeighted(weights: readonly number[], random: () => number): number {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (weights.length === 0 || total <= 0) return -1;
  let r = random() * total;
  for (let i = 0; i < weights.length; i += 1) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}

export function generateSchedule(input: GeneratorInput): GeneratorResult {
  const random = seededRandom(input.seed);
  const interests = new Set(input.interests);
  const excluded = new Set(input.excludePlaceIds ?? []);
  // A stable order, whatever order the bank listed them in.
  const places = [...input.places].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const used = new Set<string>();
  const arrival = minutesOf(input.arrivalTime, DEFAULT_ARRIVAL_TIME);
  const hasArrivalTime = parseTime(input.arrivalTime ?? '') !== null;
  const departure = minutesOf(input.departureTime, DEFAULT_DEPARTURE_TIME);
  const dayCount = input.dates.length;

  const stats: GeneratorStats = {
    filled: 0,
    borrowed: 0,
    skipped: 0,
    droppedForLimit: 0,
    hoursChecked: places.some((place) => (place.periods?.length ?? 0) > 0),
    placesWithHours: places.filter((place) => (place.periods?.length ?? 0) > 0).length,
    closedSkips: 0,
    candidates: places.length,
  };

  // Per day: the template slots after the arrival/departure rules, and the fixed blocks.
  const plans = input.dates.map((_, dayIndex) => {
    const isFirst = dayIndex === 0;
    const isLast = dayIndex === dayCount - 1;
    const blocks: { blockType: BlockType; title?: string; minutes: number }[] = [];
    if (isFirst) {
      blocks.push({ blockType: 'AIRPORT_ARRIVAL', minutes: arrival });
      if (hasArrivalTime) {
        blocks.push({
          blockType: 'CUSTOM',
          title: TRAVEL_TO_HOTEL_TITLE,
          minutes: Math.min(arrival + TRAVEL_TO_HOTEL_MINUTES, MINUTES_IN_DAY - 1),
        });
      } else {
        // No landing time on the trip: as before (the default 12:00 landing, then a rest).
        const restAfter =
          arrival >= LATE_ARRIVAL ? LATE_REST_AFTER_ARRIVAL_MINUTES : REST_AFTER_ARRIVAL_MINUTES;
        blocks.push({
          blockType: 'REST',
          minutes: Math.min(arrival + restAfter, MINUTES_IN_DAY - 1),
        });
      }
    }
    if (isLast) {
      blocks.push({
        blockType: 'CUSTOM',
        title: LEAVE_FOR_AIRPORT_TITLE,
        minutes: Math.max(0, departure - LEAVE_FOR_AIRPORT_MINUTES),
      });
    }
    const rests = blocks.flatMap((block) => (block.blockType === 'REST' ? [block.minutes] : []));
    return {
      slots: spaceRestBlocks(slotsForDay(isFirst, isLast, arrival, departure), rests),
      blocks,
    };
  });

  // Keep within the item limits: drop the least important slots on every day, then cut.
  const count = () => plans.reduce((sum, plan) => sum + plan.slots.length + plan.blocks.length, 0);
  for (const key of DROP_ORDER) {
    if (count() <= MAX_SCHEDULE_ITEMS) break;
    for (const plan of plans) {
      const before = plan.slots.length;
      plan.slots = plan.slots.filter((slot) => slot.key !== key);
      stats.droppedForLimit += before - plan.slots.length;
    }
  }
  for (let i = plans.length - 1; i >= 0 && count() > MAX_SCHEDULE_ITEMS; i -= 1) {
    while (plans[i].slots.length > 0 && count() > MAX_SCHEDULE_ITEMS) {
      plans[i].slots.pop();
      stats.droppedForLimit += 1;
    }
  }

  const items: GeneratedItem[] = [];
  plans.forEach((plan, dayIndex) => {
    const weekday = weekdayOf(input.dates[dayIndex]);
    const entries: { minutes: number; item: ItemDraft }[] = [];
    for (const block of plan.blocks) {
      entries.push({
        minutes: block.minutes,
        item: {
          kind: 'block',
          blockType: block.blockType,
          ...(block.title ? { title: block.title } : {}),
          dayIndex,
          time: toTime(block.minutes),
        },
      });
    }

    let previous: LatLng | null = null;
    for (const slot of plan.slots) {
      const minutes = parseTime(slot.time) as number;
      if (slot.kind === 'block') {
        entries.push({
          minutes,
          item: { kind: 'block', blockType: slot.blockType, dayIndex, time: slot.time },
        });
        continue;
      }
      const choice = choosePlace(slot.key, slot.time, weekday, previous);
      if (!choice) {
        stats.skipped += 1;
        continue;
      }
      used.add(choice.place.id);
      stats.filled += 1;
      if (choice.borrowed) stats.borrowed += 1;
      previous = choice.place;
      entries.push({
        minutes,
        item: { kind: 'place', placeId: choice.place.id, dayIndex, time: slot.time },
      });
    }

    entries
      .sort((a, b) => a.minutes - b.minutes)
      .slice(0, MAX_ITEMS_PER_DAY)
      .forEach(({ item }, order) => {
        items.push({ ...item, itemId: seededUuid(random), order } as GeneratedItem);
      });
  });

  return { items, stats };

  /** The group's places (then the closest groups'), seeded and weighted; null when none fit. */
  function choosePlace(
    group: SlotGroup,
    time: string,
    weekday: number,
    previous: LatLng | null,
  ): { place: GeneratorPlace; borrowed: boolean } | null {
    for (const [index, key] of [group, ...BORROW_ORDER[group]].entries()) {
      const categories = new Set<TripInterest>(GROUP_CATEGORIES[key]);
      const open = places.filter((place) => {
        if (used.has(place.id) || !categories.has(place.category)) return false;
        const status = checkOpeningHours(place.periods, weekday, time).status;
        // Unknown hours are allowed; closed (or closing within the hour) is not.
        if (status === 'closed' || status === 'closes_soon') {
          stats.closedSkips += 1;
          return false;
        }
        return true;
      });
      if (open.length === 0) continue;

      const from = previous ?? input.hotel;
      const distances = open.map((place) => haversineMeters(from, place));
      // One neighborhood: skip far hops while a closer candidate exists.
      const near = open.filter((_, i) => distances[i] <= MAX_HOP_METERS);
      const pool = near.length > 0 ? near : open;
      const poolDistances =
        near.length > 0 ? distances.filter((d) => d <= MAX_HOP_METERS) : distances;
      const decay = previous ? HOP_DECAY_METERS : FIRST_HOP_DECAY_METERS;
      const weights = pool.map((place, i) => {
        let weight = Math.exp(-poolDistances[i] / decay);
        if (interests.size > 0 && interests.has(place.category)) weight *= INTEREST_BOOST;
        weight *= ratingFactor(place.rating);
        if (excluded.has(place.id)) weight *= EXCLUDED_FACTOR;
        return Math.max(weight, 1e-9);
      });
      const picked = pickWeighted(weights, random);
      if (picked >= 0) return { place: pool[picked], borrowed: index > 0 };
    }
    return null;
  }
}
