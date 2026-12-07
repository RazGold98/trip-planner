import { escapeHtml } from './telegram-format';

/** The persistent Hebrew buttons for linked chats. */
export const BUTTONS = {
  today: 'היום',
  tomorrow: 'מחר',
  schedule: 'כל הלוז',
  help: 'עזרה',
  switchTrip: 'החלף טיול',
  newChat: 'שיחה חדשה',
} as const;
/** Typed (not a button, to avoid accidental taps): unlinks like /stop. */
export const UNLINK_WORD = 'ניתוק';

export const MAIN_KEYBOARD: string[][] = [
  [BUTTONS.today, BUTTONS.tomorrow],
  [BUTTONS.schedule, BUTTONS.help],
  [BUTTONS.switchTrip, BUTTONS.newChat],
];

/** The bot's fixed Hebrew messages (Telegram HTML; dynamic values are escaped). */
export const TEXTS = {
  welcome: 'מעולה, התחברנו! אני יוני, המדריך שלך. לחצו על אחד הכפתורים למטה כדי לראות את הלוז.',
  linkExpired: 'הקישור פג תוקף. חזור לאתר ולחץ שוב על ״הטיול מוכן״.',
  notLinked: 'כדי להתחיל, התחברו דרך האתר: בלוז לוחצים על ״הטיול מוכן״.',
  startUnlinked: [
    'שלום, אני יוני, המדריך שלך לטיול 👋',
    'כדי להתחבר: נכנסים לטיול באתר, ובלוז לוחצים על ״הטיול מוכן״. הכפתור יפתח את הצ׳אט הזה ויחבר אותו לחשבון שלך.',
  ].join('\n\n'),
  startLinked: 'כבר התחברנו 🙂 לחצו על אחד הכפתורים למטה כדי לראות את הלוז.',
  help: [
    '<b>הכפתורים למטה</b>',
    `${BUTTONS.today} - הלוז של היום`,
    `${BUTTONS.tomorrow} - הלוז של מחר`,
    `${BUTTONS.schedule} - כל הימים עם כפתורים למעבר בין ימים`,
    `${BUTTONS.help} - ההודעה הזו`,
    `${BUTTONS.switchTrip} - בחירת הטיול שאני מראה`,
    `${BUTTONS.newChat} - מתחילים שיחה מחדש (הטיול שנבחר נשאר)`,
    '',
    'אפשר גם לכתוב לי שאלה חופשית על הטיול, למשל:',
    '״המוזיאון פתוח ב-20:00?״',
    '״מה יש לי מחר?״',
    '',
    'ואפשר לבקש שינוי בלוז, למשל:',
    '״תעביר את המוזיאון ליום השלישי״',
    '״תוסיף את הפיצרייה ביום הראשון ב-20:00״',
    '״תוריד את השוק״',
    'אני מראה את השינוי, והוא נשמר רק אחרי שלוחצים ״אשר ✓״.',
    '',
    `<i>כדי לנתק את הצ׳אט מהאתר, שלחו ״${UNLINK_WORD}״.</i>`,
  ].join('\n'),
  unknown:
    'לא הבנתי 🙂 לחצו על אחד הכפתורים למטה: היום, מחר, כל הלוז, עזרה, החלף טיול או שיחה חדשה.',
  stopped: 'ניתקתי את הצ׳אט מהחשבון באתר. כדי להתחבר שוב, לוחצים באתר על ״הטיול מוכן״.',
  noTrips: 'אין עדיין טיולים. אפשר ליצור אחד באתר.',
  chooseTrip: 'על איזה טיול מדובר?',
  pickDay: 'לאיזה יום לחזור? בחרו יום:',
  tripGone: 'הטיול הזה כבר לא זמין',
  failed: 'משהו השתבש. נסו שוב בעוד רגע.',
  agentFallback: 'לא הצלחתי לענות על זה כרגע, אפשר לנסות לנסח אחרת',
  agentTooLong: 'ההודעה ארוכה מדי 🙂 אפשר לקצר לעד 500 תווים ולשלוח שוב.',
  agentUserLimit:
    'הגעת למכסת השאלות היומית שלך. אפשר לשאול שוב מחר, ובינתיים הכפתורים למטה עובדים כרגיל.',
  newChat: 'התחלנו שיחה חדשה. הטיול שנבחר נשאר כמו שהיה.',
  agentDailyLimit:
    'הגעתי למכסת השאלות של היום. אפשר לנסות שוב מחר, ובינתיים הכפתורים למטה עובדים כרגיל.',
} as const;

/** Proposals of schedule changes (built by code, never by the model). */
export const PROPOSAL_TEXTS = {
  header: 'הצעה לשינוי בלוז:',
  question: 'לאשר את השינוי?',
  approve: 'אשר ✓',
  cancel: 'בטל',
  closedWarning: '⚠️ לפי שעות הפתיחה הרגילות ב-Google, המקום סגור בשעה הזו.',
  cancelled: 'ההצעה בוטלה. הלוז לא השתנה.',
  stale: 'ההצעה כבר לא בתוקף.',
  changed: 'הלוז השתנה בינתיים, אז לא עדכנתי כלום. אפשר לבקש שוב.',
  outsideTrip:
    'בלוז יש פעילויות בימים שאחרי סוף הטיול, אז לא עדכנתי כלום כדי לא למחוק אותן. אפשר לסדר אותן באתר ולבקש שוב.',
  failed: 'לא הצלחתי לעדכן את הלוז. אפשר לנסות שוב בעוד רגע.',
} as const;

/** One change, described with names and days the code looked up (plain text). */
export type ChangeDescription =
  | { operation: 'add'; name: string; day: string; time?: string }
  | {
      operation: 'move';
      name: string;
      fromDay: string;
      fromTime?: string;
      toDay: string;
      toTime?: string;
    }
  | { operation: 'remove'; name: string; day: string; time?: string };

/** "➕ להוסיף את Pizzeria ליום חמישי 10.12 בשעה 20:00" */
export function proposalLine(change: ChangeDescription): string {
  switch (change.operation) {
    case 'add':
      return `➕ להוסיף את ${change.name} ל${change.day}${change.time ? ` בשעה ${change.time}` : ''}`;
    case 'move':
      return (
        `🔀 להעביר את ${change.name} מ${change.fromDay}${change.fromTime ? ` (${change.fromTime})` : ''}` +
        ` ל${change.toDay}${change.toTime ? ` בשעה ${change.toTime}` : ''}`
      );
    case 'remove':
      return `➖ להוריד את ${change.name} מ${change.day}${change.time ? ` (${change.time})` : ''}`;
  }
}

/** The whole preview (plain text; escaped when sent). */
export function proposalPreviewText(
  change: ChangeDescription,
  extra: { note?: string; closedWarning?: boolean; googleSource?: boolean } = {},
): string {
  return [
    PROPOSAL_TEXTS.header,
    proposalLine(change),
    ...(extra.note ? [`הערה: ${extra.note}`] : []),
    ...(extra.closedWarning ? [PROPOSAL_TEXTS.closedWarning] : []),
    ...(extra.googleSource ? ['', AGENT_GOOGLE_SOURCE] : []),
    '',
    PROPOSAL_TEXTS.question,
  ].join('\n');
}

/** "עודכן ✓ נוסף ללוז: Pizzeria, יום חמישי 10.12 בשעה 20:00" */
export function appliedText(change: ChangeDescription): string {
  switch (change.operation) {
    case 'add':
      return `עודכן ✓ נוסף ללוז: ${change.name}, ${change.day}${change.time ? ` בשעה ${change.time}` : ''}`;
    case 'move':
      return `עודכן ✓ הועבר: ${change.name}, ל${change.toDay}${change.toTime ? ` בשעה ${change.toTime}` : ''}`;
    case 'remove':
      return `עודכן ✓ הוסר מהלוז: ${change.name}, ${change.day}`;
  }
}

/** The last line of an agent answer that uses place data. */
export const AGENT_GOOGLE_SOURCE = 'מקור: Google Maps';

/** "הלוז לטיול לרומא מוכן 🎒" */
export function scheduleReadyText(destination: string): string {
  return `<b>הלוז לטיול ל${escapeHtml(destination)} מוכן 🎒</b>`;
}

/** "היום" or "מחר" on a date outside the selected trip (`label`: plain trip label with its dates). */
export function outsideTripText(which: 'today' | 'tomorrow', date: string, label: string): string {
  const when = which === 'today' ? 'היום' : 'מחר';
  return [
    `${when} (${date}) לא בתוך הטיול שבחרת: ${escapeHtml(label)}.`,
    'אפשר ללחוץ על ״החלף טיול״, או על ״כל הלוז״ כדי לראות את כל הימים.',
  ].join('\n');
}

/** After a trip button: "בחרת: <label>". */
export function chosenTripText(label: string): string {
  return `בחרת: ${escapeHtml(label)}`;
}

/** "החלף טיול" with a single trip. */
export function onlyTripText(label: string): string {
  return `יש לך רק טיול אחד: ${escapeHtml(label)}`;
}

export type BotAction =
  'today' | 'tomorrow' | 'schedule' | 'help' | 'stop' | 'switchTrip' | 'newChat';

const BUTTON_ACTIONS: ReadonlyMap<string, BotAction> = new Map([
  [BUTTONS.today, 'today'],
  [BUTTONS.tomorrow, 'tomorrow'],
  [BUTTONS.schedule, 'schedule'],
  [BUTTONS.help, 'help'],
  [BUTTONS.switchTrip, 'switchTrip'],
  [BUTTONS.newChat, 'newChat'],
  [UNLINK_WORD, 'stop'],
]);

/**
 * The action of a Hebrew button text (or the word "ניתוק"), or null. Exact match after
 * removing direction marks (U+200E, U+200F, U+202A-U+202E), surrounding spaces and
 * trailing punctuation.
 */
export function buttonAction(text: string): BotAction | null {
  const clean = text
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .trim()
    .replace(/[\s.,!?;:…׃״"'\u05be-]+$/u, '')
    .trim();
  return BUTTON_ACTIONS.get(clean) ?? null;
}
