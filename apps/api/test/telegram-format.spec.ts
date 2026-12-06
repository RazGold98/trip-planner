import { secretMatches } from '../src/telegram/telegram.controller';
import {
  addDays,
  dateInZone,
  dayTitle,
  pickActiveTrip,
  shortDate,
  tripDayIndex,
} from '../src/telegram/telegram-dates';
import {
  type DayEntry,
  dayCallbackData,
  EMPTY_DAY_TEXT,
  escapeHtml,
  formatDay,
  formatEntry,
  GOOGLE_SOURCE_LINE,
  mapsUrl,
  parseDayCallback,
  TELEGRAM_MESSAGE_LIMIT,
  UNKNOWN_PLACE_NAME,
} from '../src/telegram/telegram-format';
import { parseCommand, parseUpdate } from '../src/telegram/telegram-update';
import { errorKind } from '../src/telegram/telegram.client';
import { buttonAction } from '../src/telegram/telegram-texts';

const trip = (start: string, end: string, name = `${start}..${end}`) => ({
  name,
  startDate: new Date(`${start}T00:00:00Z`),
  endDate: new Date(`${end}T00:00:00Z`),
});

describe('pickActiveTrip (unit)', () => {
  const past = trip('2026-10-01', '2026-10-05', 'past');
  const older = trip('2026-06-01', '2026-06-05', 'older');
  const current = trip('2026-12-01', '2026-12-10', 'current');
  const next = trip('2027-01-10', '2027-01-12', 'next');
  const later = trip('2027-03-01', '2027-03-02', 'later');

  it('picks the trip that includes today', () => {
    expect(pickActiveTrip([past, next, current], '2026-12-05')?.name).toBe('current');
  });

  it('counts the first and last days as inside the trip', () => {
    expect(pickActiveTrip([current, next], '2026-12-01')?.name).toBe('current');
    expect(pickActiveTrip([current, next], '2026-12-10')?.name).toBe('current');
  });

  it('prefers the latest to start when trips overlap', () => {
    const inside = trip('2026-12-04', '2026-12-06', 'inside');
    expect(pickActiveTrip([current, inside], '2026-12-05')?.name).toBe('inside');
  });

  it('else the next upcoming trip', () => {
    expect(pickActiveTrip([later, past, next], '2026-12-20')?.name).toBe('next');
  });

  it('else the most recently ended trip', () => {
    expect(pickActiveTrip([older, past], '2026-12-20')?.name).toBe('past');
  });

  it('null without trips', () => {
    expect(pickActiveTrip([], '2026-12-20')).toBeNull();
  });
});

describe('today and tomorrow in a time zone (unit)', () => {
  it('uses the wall clock of the zone, not UTC', () => {
    // 22:30 UTC on Dec 9 is already Dec 10 in Jerusalem (UTC+2 in winter).
    const late = new Date('2026-12-09T22:30:00Z');
    expect(dateInZone(late, 'Asia/Jerusalem')).toBe('2026-12-10');
    expect(dateInZone(late, 'UTC')).toBe('2026-12-09');
    expect(dateInZone(late, 'America/New_York')).toBe('2026-12-09');
  });

  it('just before and after midnight in Jerusalem', () => {
    expect(dateInZone(new Date('2026-12-09T21:59:59Z'), 'Asia/Jerusalem')).toBe('2026-12-09');
    expect(dateInZone(new Date('2026-12-09T22:00:00Z'), 'Asia/Jerusalem')).toBe('2026-12-10');
    // Summer time (UTC+3).
    expect(dateInZone(new Date('2026-07-01T21:00:00Z'), 'Asia/Jerusalem')).toBe('2026-07-02');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('finds the trip day of a date, or null outside the trip', () => {
    const t = trip('2026-12-10', '2026-12-12');
    expect(tripDayIndex(t, '2026-12-09')).toBeNull();
    expect(tripDayIndex(t, '2026-12-10')).toBe(0);
    expect(tripDayIndex(t, '2026-12-12')).toBe(2);
    expect(tripDayIndex(t, '2026-12-13')).toBeNull();
  });

  it('titles a day in Hebrew', () => {
    expect(dayTitle('2026-12-10')).toBe('יום חמישי 10.12');
    expect(dayTitle('2026-12-12')).toBe('יום שבת 12.12');
    expect(shortDate('2027-01-05')).toBe('5.1');
  });
});

describe('day messages (unit)', () => {
  const place = (placeId: string, name?: string, extra: Partial<DayEntry> = {}): DayEntry =>
    ({ kind: 'place', placeId, name, ...extra }) as DayEntry;

  it('escapes HTML in every dynamic value', () => {
    expect(escapeHtml('<b>"Tom & Jerry"</b>')).toBe(
      '&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;',
    );
    const [msg] = formatDay('יום <x>', [
      place('p1', 'Café <script>alert(1)</script> & "Bar"', { note: 'note <i>x</i> & y' }),
      { kind: 'block', blockType: 'CUSTOM', title: 'Swim <b>now</b>' },
    ]);
    expect(msg).not.toContain('<script>');
    expect(msg).not.toContain('<x>');
    expect(msg).toContain('Café &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Bar&quot;');
    expect(msg).toContain('<i>note &lt;i&gt;x&lt;/i&gt; &amp; y</i>');
    expect(msg).toContain('📌 Swim &lt;b&gt;now&lt;/b&gt;');
    expect(msg.startsWith('<b>יום &lt;x&gt;</b>')).toBe(true);
  });

  it('links the place name to Google Maps by name and place id', () => {
    const url = mapsUrl('ChIJabc_123', 'Pizza & Co');
    expect(url).toBe(
      'https://www.google.com/maps/search/?api=1&query=Pizza%20%26%20Co&query_place_id=ChIJabc_123',
    );
    expect(formatEntry(place('ChIJabc_123', 'Pizza & Co'))).toBe(
      `• <a href="${escapeHtml(url)}">Pizza &amp; Co</a>`,
    );
  });

  it('puts the time first and the note on its own line', () => {
    expect(formatEntry(place('p1', 'Museum', { time: '09:30', note: 'tickets online' }))).toBe(
      `<b>09:30</b> · <a href="${escapeHtml(mapsUrl('p1', 'Museum'))}">Museum</a>\n<i>tickets online</i>`,
    );
  });

  it('labels blocks with an emoji', () => {
    const [msg] = formatDay('t', [
      { kind: 'block', blockType: 'AIRPORT_ARRIVAL', time: '08:00' },
      { kind: 'block', blockType: 'REST' },
      { kind: 'block', blockType: 'NAP' },
      { kind: 'block', blockType: 'CUSTOM', title: 'ים' },
    ]);
    expect(msg).toContain('<b>08:00</b> · ✈️ הגעה מהשדה');
    expect(msg).toContain('• 😴 מנוחה');
    expect(msg).toContain('• 🛌 שנ״צ');
    expect(msg).toContain('• 📌 ים');
    // Only blocks: no Google source line.
    expect(msg).not.toContain(GOOGLE_SOURCE_LINE);
  });

  it('shows a missing name as unavailable, with a map link by place id', () => {
    const line = formatEntry(place('ChIJgone'));
    expect(line).toContain(UNKNOWN_PLACE_NAME);
    expect(line).toContain('query_place_id=ChIJgone');
  });

  it('adds the Google source line when the day has places', () => {
    const [msg] = formatDay('t', [place('p1', 'A')]);
    expect(msg.endsWith(`<i>${GOOGLE_SOURCE_LINE}</i>`)).toBe(true);
  });

  it('says an empty day is empty (no source line)', () => {
    expect(formatDay('יום ב׳', [])).toEqual([`<b>יום ב׳</b>\n\n${EMPTY_DAY_TEXT}`]);
  });

  it('splits a long day under 4096 characters without cutting an entry', () => {
    const entries = Array.from({ length: 15 }, (_, i) =>
      place(`place-${i}`, `${'שם ארוך מאוד '.repeat(8)}${i}`, {
        note: 'הערה '.repeat(40),
        time: '10:00',
      }),
    );
    const messages = formatDay('יום חמישי 10.12', entries);
    expect(messages.length).toBeGreaterThan(1);
    for (const msg of messages) {
      expect(msg.length).toBeLessThanOrEqual(TELEGRAM_MESSAGE_LIMIT);
      expect(msg).toContain(GOOGLE_SOURCE_LINE);
    }
    expect(messages[1].startsWith('<b>יום חמישי 10.12 (המשך)</b>')).toBe(true);
    // Every entry appears exactly once, whole.
    const all = messages.join('\n');
    for (const entry of entries) expect(all.split(formatEntry(entry)).length).toBe(2);
  });

  it('splits with a small limit too, keeping order', () => {
    const entries = ['A', 'B', 'C', 'D'].map(
      (n) => ({ kind: 'block', blockType: 'CUSTOM', title: n }) as DayEntry,
    );
    const messages = formatDay('t', entries, 25);
    expect(messages.length).toBeGreaterThan(1);
    for (const msg of messages) expect(msg.length).toBeLessThanOrEqual(25);
    expect(messages.join('|').replace(/[^A-D]/g, '')).toBe('ABCD');
  });

  it('builds and reads day button data under 64 bytes', () => {
    const data = dayCallbackData('0123456789abcdef01234567', 13);
    expect(Buffer.byteLength(data)).toBeLessThan(64);
    expect(parseDayCallback(data)).toEqual({ tripId: '0123456789abcdef01234567', dayIndex: 13 });
    expect(parseDayCallback('d:nope:1')).toBeNull();
    expect(parseDayCallback('x:0123456789abcdef01234567:1')).toBeNull();
  });
});

describe('Telegram updates and commands (unit)', () => {
  it('reads a text message and ignores extra fields', () => {
    expect(
      parseUpdate({
        update_id: 5,
        message: {
          message_id: 1,
          from: { id: 9, is_bot: false, first_name: 'A', language_code: 'he' },
          chat: { id: 9, type: 'private', first_name: 'A' },
          date: 1,
          text: '/today',
          entities: [{ type: 'bot_command', offset: 0, length: 6 }],
        },
        extra_field: { anything: true },
      }),
    ).toEqual({ type: 'message', updateId: 5, chatId: 9, chatType: 'private', text: '/today' });
  });

  it('marks non-text messages and unknown updates as ignored, and rejects junk', () => {
    expect(
      parseUpdate({ update_id: 1, message: { chat: { id: 1, type: 'private' }, sticker: {} } }),
    ).toEqual({
      type: 'ignored',
      updateId: 1,
    });
    expect(parseUpdate({ update_id: 2, edited_message: {} })).toEqual({
      type: 'ignored',
      updateId: 2,
    });
    expect(parseUpdate({ message: {} })).toBeNull();
    expect(parseUpdate('nope')).toBeNull();
    expect(parseUpdate({ update_id: '3' })).toBeNull();
  });

  it('reads a callback query', () => {
    expect(
      parseUpdate({
        update_id: 7,
        callback_query: {
          id: 'cb1',
          from: { id: 9 },
          data: 'd:x:1',
          chat_instance: 'z',
          message: { message_id: 44, chat: { id: 9, type: 'private' }, text: 'hi' },
        },
      }),
    ).toEqual({
      type: 'callback',
      updateId: 7,
      callbackId: 'cb1',
      data: 'd:x:1',
      chatId: 9,
      chatType: 'private',
      messageId: 44,
    });
  });

  it('parses commands with an argument or the bot name', () => {
    expect(parseCommand('/start abc_DEF-1')).toEqual({ command: 'start', arg: 'abc_DEF-1' });
    expect(parseCommand('/today@YoniTripGuideBot')).toEqual({ command: 'today', arg: '' });
    expect(parseCommand('/Schedule')).toEqual({ command: 'schedule', arg: '' });
    expect(parseCommand('hello')).toBeNull();
  });
});

describe('webhook secret and Telegram errors (unit)', () => {
  it('compares the secret exactly', () => {
    const secret = 'a-very-long-secret_123';
    expect(secretMatches(secret, secret)).toBe(true);
    expect(secretMatches(`${secret}x`, secret)).toBe(false);
    expect(secretMatches(secret.slice(1), secret)).toBe(false);
    expect(secretMatches(undefined, secret)).toBe(false);
    expect(secretMatches('', secret)).toBe(false);
    expect(secretMatches(['a'], secret)).toBe(false);
  });

  it('classifies Telegram errors', () => {
    expect(errorKind(403, 'Forbidden: bot was blocked by the user')).toBe('blocked');
    expect(errorKind(403, 'Forbidden: user is deactivated')).toBe('chat_gone');
    expect(errorKind(400, 'Bad Request: chat not found')).toBe('chat_gone');
    expect(errorKind(400, 'Bad Request: message is not modified')).toBe('rejected');
    expect(errorKind(429, 'Too Many Requests: retry after 5')).toBe('rate_limited');
    expect(errorKind(502, 'Bad Gateway')).toBe('unavailable');
  });
});

describe('Hebrew button texts (unit)', () => {
  it('maps each button exactly', () => {
    expect(buttonAction('היום')).toBe('today');
    expect(buttonAction('מחר')).toBe('tomorrow');
    expect(buttonAction('כל הלוז')).toBe('schedule');
    expect(buttonAction('עזרה')).toBe('help');
    expect(buttonAction('ניתוק')).toBe('stop');
  });

  it('ignores surrounding spaces and trailing punctuation', () => {
    expect(buttonAction('  היום \n')).toBe('today');
    expect(buttonAction('מחר!')).toBe('tomorrow');
    expect(buttonAction('כל הלוז...')).toBe('schedule');
    expect(buttonAction('עזרה?')).toBe('help');
    expect(buttonAction('ניתוק.')).toBe('stop');
  });

  it('ignores invisible direction marks', () => {
    expect(buttonAction('‏היום‎')).toBe('today');
    expect(buttonAction('‫כל הלוז‬')).toBe('schedule');
    expect(buttonAction('‪מחר‮')).toBe('tomorrow');
  });

  it('does not match other text', () => {
    for (const text of [
      '',
      'היום בבוקר',
      'מה היום',
      'כל',
      'הלוז',
      'today',
      '/today',
      'עזרה עזרה',
    ]) {
      expect(buttonAction(text)).toBeNull();
    }
  });
});
