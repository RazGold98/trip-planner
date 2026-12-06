import { escapeHtml } from './telegram-format';

/** The bot's fixed Hebrew messages (Telegram HTML; dynamic values are escaped). */
export const TEXTS = {
  welcome: 'מעולה, התחברנו! אני יוני, המדריך שלך. אפשר לבקש /today, /tomorrow או /schedule.',
  linkExpired: 'הקישור פג תוקף. חזור לאתר ולחץ שוב על ״הטיול מוכן״.',
  notLinked: 'כדי להתחיל, התחברו דרך האתר: בלוז לוחצים על ״הטיול מוכן״.',
  startUnlinked: [
    'שלום, אני יוני, המדריך שלך לטיול 👋',
    'כדי להתחבר: נכנסים לטיול באתר, ובלוז לוחצים על ״הטיול מוכן״. הכפתור יפתח את הצ׳אט הזה ויחבר אותו לחשבון שלך.',
  ].join('\n\n'),
  startLinked: 'כבר התחברנו 🙂 אפשר לבקש /today, /tomorrow או /schedule.',
  help: [
    '<b>מה אפשר לבקש ממני</b>',
    '/today · הלוז של היום',
    '/tomorrow · הלוז של מחר',
    '/schedule · כל הלוז, יום אחרי יום',
    '/stop · ניתוק הצ׳אט מהאתר',
    '/help · העזרה הזאת',
  ].join('\n'),
  unknown: 'לא הבנתי 🙂 אפשר לבקש /today, /tomorrow או /schedule. לכל הפקודות: /help',
  stopped: 'ניתקתי את הצ׳אט מהחשבון באתר. כדי להתחבר שוב, לוחצים באתר על ״הטיול מוכן״.',
  noTrips: 'אין עדיין טיולים. אפשר ליצור טיול באתר.',
  pickDay: 'לאיזה יום לחזור? בחרו יום:',
  tripGone: 'הטיול הזה כבר לא זמין',
  failed: 'משהו השתבש. נסו שוב בעוד רגע.',
} as const;

/** "הלוז לטיול לרומא מוכן 🎒" */
export function scheduleReadyText(destination: string): string {
  return `<b>הלוז לטיול ל${escapeHtml(destination)} מוכן 🎒</b>`;
}

/** /today or /tomorrow on a date outside the trip. */
export function outsideTripText(
  which: 'today' | 'tomorrow',
  date: string,
  destination: string,
  start: string,
  end: string,
): string {
  const when = which === 'today' ? 'היום' : 'מחר';
  return [
    `${when} (${date}) לא בתוך הטיול ל${escapeHtml(destination)}, שהוא מ־${start} עד ${end}.`,
    'כדי לראות את כל הלוז, שלחו /schedule.',
  ].join('\n');
}
