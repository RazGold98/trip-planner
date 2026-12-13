/**
 * The new-trip wizard's pure logic (no React, no network): the steps, what each step
 * needs, which step a ?step= address may open, the dates check and the trip length.
 */
import type { CreateTripBody } from '../api/trips';
import type { DestinationBody } from './destination-form';
import { checkFlightTimes, FLIGHT_TIME_PATTERN } from './flight-times.ts';
import { tripDays } from './trip-days.ts';

export const WIZARD_STEP_COUNT = 5;
export type WizardStep = 1 | 2 | 3 | 4 | 5;

/** Purposes that answer "עם מי נוסעים?" (one is required, the rest stay optional). */
export const WHO_PURPOSES = ['couples_getaway', 'family', 'friends', 'solo'] as const;

export const WIZARD_TEXTS = {
  progress: (step: number) => `${step} מתוך ${WIZARD_STEP_COUNT}`,
  back: 'חזרה',
  next: 'המשך',
  skip: 'דלג',
  cancel: 'ביטול',
  stepPrefix: 'שלב ',
  questions: {
    1: 'לאן טסים?',
    2: 'מתי נוסעים?',
    3: 'עם מי נוסעים?',
    4: (city: string) => (city ? `איך תרצו לגלות את ${city}?` : 'איך תרצו לגלות את היעד?'),
    5: 'איפה ישנים?',
  },
  destinationHint: 'חפשו עיר ובחרו אותה מהרשימה',
  datesLegend: 'תאריכי הטיול',
  start: 'יציאה',
  end: 'חזרה',
  startRequired: 'בחרו תאריך יציאה',
  endRequired: 'בחרו תאריך חזרה',
  endBeforeStart: 'תאריך החזרה לא יכול להיות לפני תאריך היציאה',
  flightsToggle: 'זמני טיסה',
  optional: '(לא חובה)',
  flightsHint: 'עוזר לנו לבנות לוז שמתחשב בטיסות',
  arrival: 'נחיתה',
  departure: 'טיסה חזרה',
  cityPlaceholder: 'לדוגמה: רומא',
  whoLegend: 'עם מי נוסעים',
  whoRequired: 'בחרו עם מי נוסעים',
  more: 'עוד על הטיול',
  selected: (count: number) => (count === 1 ? 'נבחרה אחת' : `נבחרו ${count}`),
  discoverHint: 'אפשר לבחור כמה. כל בחירה פותחת אפשרויות מדויקות יותר',
  discoverLegend: 'תחומי עניין',
  chipsLabel: (card: string) => `${card}: מה בדיוק?`,
  optionsLoading: 'טוען אפשרויות…',
  optionsFailed: 'לא הצלחנו לטעון את האפשרויות',
  retry: 'נסו שוב',
  hotelLabel: 'שם המלון',
  hotelPlaceholder: 'חפשו מלון או הקלידו את שמו',
  hotelRequired: 'הקלידו את שם המלון או בחרו אותו מהרשימה',
  hotelInterrupted: 'בחירת המלון לא הושלמה. בחרו אותו שוב מהרשימה.',
  hotelAddress: 'כתובת המלון',
  notes: 'הערות',
  summaryLegend: 'הטיול שלכם',
  summaryDestination: 'יעד',
  summaryDates: 'תאריכים',
  summaryWho: 'עם מי',
  summaryInterests: 'תחומים',
  summaryNoInterests: 'לא נבחרו',
  edit: 'עריכה',
  build: 'בנה לי מסלול',
  saving: 'שומר…',
  saveFailed: 'לא הצלחנו לשמור את הטיול. הבחירות שלכם נשארו, אפשר לנסות שוב.',
  restored: 'שמרנו את הבחירות שלכם. בחרו שוב את העיר כדי להמשיך',
  restart: 'התחלה מחדש',
  confirmCancel: 'לצאת מהאשף? הבחירות שלכם יימחקו.',
  confirmCancelYes: 'כן, לצאת',
  confirmRestart: 'להתחיל מחדש? הבחירות שלכם יימחקו.',
  confirmRestartYes: 'כן, להתחיל מחדש',
  confirmNo: 'להישאר',
} as const;

/** What the steps check. Serializable: kept in sessionStorage (see wizard-draft.ts), no Google data. */
export type WizardDraft = {
  startDate: string;
  endDate: string;
  arrivalTime: string;
  departureTime: string;
  purposes: string[];
  interests: string[];
  notes: string;
};

export const EMPTY_DRAFT: WizardDraft = {
  startDate: '',
  endDate: '',
  arrivalTime: '',
  departureTime: '',
  purposes: [],
  interests: [],
  notes: '',
};

/** The required-data view of the wizard: the draft plus whether a city and hotel are set. */
export type WizardProgress = {
  draft: WizardDraft;
  /** A city picked from the list, or typed with its country while the search is down. */
  hasDestination: boolean;
  hasHotel: boolean;
};

/** "?step=3" → 3. Anything else (missing, "abc", "0", "9", "2.5") → null. */
export function parseStep(value: string | null | undefined): WizardStep | null {
  if (!value || !/^[1-9]$/.test(value)) return null;
  const step = Number(value);
  return step >= 1 && step <= WIZARD_STEP_COUNT ? (step as WizardStep) : null;
}

export type DatesCheck =
  | { ok: true }
  | {
      ok: false;
      field: 'startDate' | 'endDate' | 'arrivalTime' | 'departureTime';
      message: string;
    };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Step 2: both dates, the end not before the start, and the optional flight times. */
export function checkDates(draft: WizardDraft): DatesCheck {
  if (!ISO_DATE.test(draft.startDate)) {
    return { ok: false, field: 'startDate', message: WIZARD_TEXTS.startRequired };
  }
  if (!ISO_DATE.test(draft.endDate)) {
    return { ok: false, field: 'endDate', message: WIZARD_TEXTS.endRequired };
  }
  if (draft.endDate < draft.startDate) {
    return { ok: false, field: 'endDate', message: WIZARD_TEXTS.endBeforeStart };
  }
  const times = checkFlightTimes(
    draft.arrivalTime,
    draft.departureTime,
    draft.startDate,
    draft.endDate,
  );
  if (!times.ok) {
    // A bad time format can be either field; the same-day order is about the flight home.
    const arrival = draft.arrivalTime.trim();
    const field = arrival && !FLIGHT_TIME_PATTERN.test(arrival) ? 'arrivalTime' : 'departureTime';
    return { ok: false, field, message: times.message };
  }
  return { ok: true };
}

/** Days in the trip, the arrival and the return day included (as in the schedule); null if unknown. */
export function tripLength(startDate: string, endDate: string): number | null {
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate) || endDate < startDate) return null;
  const days = tripDays(startDate, endDate).length;
  return days > 0 ? days : null;
}

/** "יום אחד", "יומיים", "7 ימים". */
export function tripLengthText(days: number): string {
  if (days === 1) return 'יום אחד';
  if (days === 2) return 'יומיים';
  return `${days} ימים`;
}

/** Whether step `step` has everything it requires (optional steps are always complete). */
export function isStepComplete(step: WizardStep, progress: WizardProgress): boolean {
  switch (step) {
    case 1:
      return progress.hasDestination;
    case 2:
      return checkDates(progress.draft).ok;
    case 3:
      return progress.draft.purposes.some(isWho);
    case 4:
      return true;
    case 5:
      return progress.hasHotel;
  }
}

/**
 * The step to show for a requested step: the requested one when every earlier step is
 * complete, else the first earlier step that is not. An invalid request opens step 1.
 */
export function resolveStep(requested: WizardStep | null, progress: WizardProgress): WizardStep {
  const target = requested ?? 1;
  for (let step = 1; step < target; step += 1) {
    if (!isStepComplete(step as WizardStep, progress)) return step as WizardStep;
  }
  return target;
}

/**
 * Where "המשך" (or picking the city on step 1) goes from step `from`.
 * - Normally the next step, as a new history entry.
 * - After a redirect back to a missing step (e.g. a refresh that lost the city), to the
 *   step the user was on (`resumeStep`), REPLACING the entry: the history stays as it was.
 * Never past a step that is still missing data.
 */
export function advanceTarget(
  from: WizardStep,
  resumeStep: WizardStep | null,
  progress: WizardProgress,
): { step: WizardStep; replace: boolean } {
  if (resumeStep && resumeStep > from) {
    return { step: resolveStep(resumeStep, progress), replace: true };
  }
  const next = Math.min(from + 1, WIZARD_STEP_COUNT) as WizardStep;
  return { step: resolveStep(next, progress), replace: false };
}

/** The history state of a step that "המשך" pushed: which step it was pushed from. */
export type WizardHistoryState = { wizardStep: WizardStep; from: WizardStep };

/** This history entry is `step`, pushed by "המשך" from the step right before it. */
export function cameFromPreviousStep(state: unknown, step: WizardStep): boolean {
  if (typeof state !== 'object' || state === null) return false;
  const { wizardStep, from } = state as { wizardStep?: unknown; from?: unknown };
  return wizardStep === step && from === step - 1;
}

/**
 * The wizard's "חזרה": the same as the browser's back when the previous history entry is
 * the previous step (this entry was pushed by "המשך"); otherwise (opened by address,
 * reloaded) it replaces this entry with the previous step, so no loop builds up. Step 1
 * leaves the wizard.
 */
export function backAction(
  step: WizardStep,
  historyState: unknown,
): { kind: 'pop' } | { kind: 'replace'; step: WizardStep } | { kind: 'exit' } {
  if (step === 1) return { kind: 'exit' };
  if (cameFromPreviousStep(historyState, step)) return { kind: 'pop' };
  return { kind: 'replace', step: (step - 1) as WizardStep };
}

// ---------- Step 3: who is traveling ----------

export type WhoPurpose = (typeof WHO_PURPOSES)[number];

export const WHO_LABELS: Record<WhoPurpose, string> = {
  couples_getaway: 'זוג',
  family: 'משפחה',
  friends: 'חברים',
  solo: 'לבד',
};

export function isWho(key: string): key is WhoPurpose {
  return (WHO_PURPOSES as readonly string[]).includes(key);
}

/** The chosen "who" (the first of the four in the purposes), or null. */
export function whoOf(purposes: readonly string[]): WhoPurpose | null {
  return purposes.find(isWho) ?? null;
}

/** Picks `who`: only the previous choice among the four is removed; other purposes stay. */
export function selectWho(purposes: readonly string[], who: WhoPurpose): string[] {
  return [who, ...purposes.filter((key) => !isWho(key))];
}

/** The server's purposes for "עוד על הטיול": all except the four "who" values. */
export function morePurposes(available: readonly string[]): string[] {
  return available.filter((key) => !isWho(key));
}

/** Adds the key if missing, removes it if present (no duplicates). */
export function toggleKey(list: readonly string[], key: string): string[] {
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}

// ---------- Step 4: how to discover the city ----------

export type DiscoverCard = {
  key: string;
  label: string;
  /** Its interests, in chip order. */
  interests: readonly string[];
  /** Selected when the card is picked. */
  defaults: readonly string[];
};

/** The seven cards (all 25 interests, each exactly once). */
export const DISCOVER_CARDS: readonly DiscoverCard[] = [
  {
    key: 'food',
    label: 'אוכל וקולינריה',
    interests: [
      'restaurants',
      'street_food',
      'coffee_and_cafes',
      'wine_tasting',
      'craft_beer_and_pubs',
    ],
    defaults: ['restaurants'],
  },
  {
    key: 'culture',
    label: 'תרבות והיסטוריה',
    interests: ['museums', 'history_sites', 'architecture', 'art_galleries'],
    defaults: ['museums', 'history_sites'],
  },
  {
    key: 'nature',
    label: 'טבע ונופים',
    interests: ['nature', 'scenic_views', 'hiking', 'beaches', 'water_sports'],
    defaults: ['nature', 'scenic_views'],
  },
  {
    key: 'shopping',
    label: 'קניות',
    interests: ['shopping', 'local_markets'],
    defaults: ['shopping'],
  },
  {
    key: 'nightlife',
    label: 'חיי לילה',
    interests: ['nightlife', 'clubs', 'bars_and_cocktails', 'live_music', 'casinos'],
    defaults: ['nightlife'],
  },
  {
    key: 'rest',
    label: 'מנוחה וספא',
    interests: ['spa_and_wellness'],
    defaults: ['spa_and_wellness'],
  },
  {
    key: 'attractions',
    label: 'אטרקציות',
    interests: ['theme_parks', 'sports_events', 'photography'],
    defaults: ['theme_parks'],
  },
];

export const OTHER_CARD_KEY = 'other';
export const OTHER_CARD_LABEL = 'עוד';

/**
 * The cards for the interests the server sent: each card keeps only those (cards left with
 * none are dropped), and an extra "עוד" card holds interests the mapping does not know.
 * A card whose defaults are all missing selects its first interest instead.
 */
export function discoverCards(available: readonly string[]): DiscoverCard[] {
  const offered = new Set(available);
  const known = new Set(DISCOVER_CARDS.flatMap((card) => card.interests));
  const cards = DISCOVER_CARDS.flatMap((card) => {
    const interests = card.interests.filter((key) => offered.has(key));
    if (interests.length === 0) return [];
    const defaults = card.defaults.filter((key) => offered.has(key));
    return [{ ...card, interests, defaults: defaults.length > 0 ? defaults : [interests[0]] }];
  });
  const unknown = available.filter((key) => !known.has(key));
  if (unknown.length > 0) {
    cards.push({
      key: OTHER_CARD_KEY,
      label: OTHER_CARD_LABEL,
      interests: unknown,
      defaults: [unknown[0]],
    });
  }
  return cards;
}

/**
 * Whether a picked card opens chips: only with more than one interest (a one-interest card
 * IS that interest). The "עוד" card always does: its name does not say what was picked.
 */
export function showsChips(card: DiscoverCard): boolean {
  return card.key === OTHER_CARD_KEY || card.interests.length > 1;
}

/** Toggling chip `key` would un-pick its card (it was the card's last selected interest). */
export function chipClosesCard(
  card: DiscoverCard,
  interests: readonly string[],
  key: string,
): boolean {
  return isCardSelected(card, interests) && !isCardSelected(card, toggleKey(interests, key));
}

/** A card is selected while any of its interests is (so removing its last chip clears it). */
export function isCardSelected(card: DiscoverCard, interests: readonly string[]): boolean {
  return card.interests.some((key) => interests.includes(key));
}

/** Picking a card adds its defaults; un-picking removes all of its interests. */
export function toggleCard(card: DiscoverCard, interests: readonly string[]): string[] {
  if (isCardSelected(card, interests)) {
    return interests.filter((key) => !card.interests.includes(key));
  }
  return [...interests, ...card.defaults.filter((key) => !interests.includes(key))];
}

// ---------- Step 5: the hotel, the summary and the request body ----------

/** The notes limit (as in the trip form and the server). */
export const NOTES_MAX_LENGTH = 500;
/** The notes counter shows only from here on, close to the limit. */
export const NOTES_COUNTER_FROM = 400;

/** The hotel picked from the list (the fields the body needs). */
export type PickedHotel = { placeId: string; address: string; lat: number; lng: number };

/**
 * POST /trips body, the same as the trip form builds it: trimmed hotel name; the address of
 * the picked hotel, or the one typed with a free hotel name; optional fields only when set;
 * the picked hotel's place id and coordinates.
 */
export function buildTripBody(input: {
  destination: DestinationBody;
  hotelName: string;
  /** Null for a hotel name typed without picking from the list. */
  pickedHotel: PickedHotel | null;
  /** The typed address (used only without a picked hotel). */
  hotelAddress: string;
  draft: WizardDraft;
}): CreateTripBody {
  const { draft, pickedHotel } = input;
  const body: CreateTripBody = {
    ...input.destination,
    hotelName: input.hotelName.trim(),
    startDate: draft.startDate,
    endDate: draft.endDate,
    purposes: [...draft.purposes],
    interests: [...draft.interests],
  };
  const address = (pickedHotel ? pickedHotel.address : input.hotelAddress).trim();
  if (address) body.hotelAddress = address;
  const notes = draft.notes.trim();
  if (notes) body.notes = notes;
  if (draft.arrivalTime.trim()) body.arrivalTime = draft.arrivalTime.trim();
  if (draft.departureTime.trim()) body.departureTime = draft.departureTime.trim();
  if (pickedHotel) {
    body.googlePlaceId = pickedHotel.placeId;
    body.lat = pickedHotel.lat;
    body.lng = pickedHotel.lng;
  }
  return body;
}

/**
 * Which city a hotel belongs to: the place id of a picked city, or the typed city and
 * country (search unavailable) without case or extra spaces. Undefined without a city.
 * Compared with isDestinationChange, so a typed city counts as a change too.
 */
export function destinationKey(destination: DestinationBody | null): string | undefined {
  if (!destination) return undefined;
  if (destination.destinationPlaceId) return `place:${destination.destinationPlaceId}`;
  const plain = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
  return `text:${plain(destination.destinationCity)}|${plain(destination.destinationCountry)}`;
}

/** A summary line: up to `shown` labels, then "ועוד N" ("מסעדות, מוזיאונים ועוד 3"). */
export function shortList(labels: readonly string[], shown = 2): string {
  // "ועוד 1" says less than the label itself: one extra is shown in full.
  if (labels.length <= shown + 1) return labels.join(', ');
  return `${labels.slice(0, shown).join(', ')} ועוד ${labels.length - shown}`;
}

const summaryDate = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** "12 במרץ – 18 במרץ · 7 ימים" (the dates are calendar days, so formatted in UTC). */
export function summaryDates(startDate: string, endDate: string): string {
  const days = tripLength(startDate, endDate);
  if (days === null) return '';
  const format = (iso: string) => summaryDate.format(new Date(`${iso}T00:00:00Z`));
  return `${format(startDate)} – ${format(endDate)} · ${tripLengthText(days)}`;
}
