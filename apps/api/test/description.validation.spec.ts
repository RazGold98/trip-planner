import {
  checkDescription,
  MAX_DESCRIPTION_LENGTH,
} from '../src/descriptions/description.validation';

const reason = (text: unknown, meters = 362) => {
  const check = checkDescription(text, meters);
  return check.ok ? 'OK' : check.reason;
};

describe('checkDescription (unit)', () => {
  it('accepts a short Hebrew sentence with the place distance', () => {
    expect(reason("בית קפה קטן במרחק 362 מ' מהמלון.")).toBe('OK');
    expect(reason('מסעדת סושי במרחק 1.2 ק"מ מהמלון', 1234)).toBe('OK');
    expect(reason('מסעדת סושי במרחק 1234 מטר מהמלון', 1234)).toBe('OK');
    expect(reason('מסעדה פרסית קרובה למלון')).toBe('OK');
    expect(reason('בית קפה ליד הכיכר, קרוב למלון')).toBe('OK');
  });

  it.each([
    ['empty', '', 'EMPTY'],
    ['blank', '   ', 'EMPTY'],
    ['not a string', 42, 'EMPTY'],
    ['too long', 'א'.repeat(MAX_DESCRIPTION_LENGTH + 1), 'TOO_LONG'],
    ['two sentences', 'בית קפה קרוב. יש בו מאפים.', 'MULTIPLE_SENTENCES'],
    ['a line break', 'בית קפה קרוב\nליד המלון', 'MULTIPLE_SENTENCES'],
    ['a URL', 'בית קפה, פרטים ב www.cafe.com', 'URL'],
    ['a foreign number', 'בית קפה שנפתח ב 1998 ליד המלון', 'FOREIGN_NUMBER'],
    ['another distance', "בית קפה במרחק 500 מ' מהמלון", 'FOREIGN_NUMBER'],
    ['"#1"', 'בית הקפה #1 באזור', 'FOREIGN_NUMBER'],
    ['הכי', 'בית הקפה הכי טוב באזור', 'FORBIDDEN_WORD'],
    ['מפורסם', 'בית קפה מפורסם ליד המלון', 'FORBIDDEN_WORD'],
    ['פופולרי (inflected, with prefix)', 'מקום פופולרית והפופולריים', 'FORBIDDEN_WORD'],
    ['מומלץ', 'בית קפה מומלץ ליד המלון', 'FORBIDDEN_WORD'],
    ['מצוין', 'קפה מצוין ליד המלון', 'FORBIDDEN_WORD'],
    ['מושלם', 'מקום מושלם לקפה', 'FORBIDDEN_WORD'],
    ['אגדי', 'בית קפה אגדי', 'FORBIDDEN_WORD'],
    ['כוכב', 'מסעדה עם כוכב', 'FORBIDDEN_WORD'],
    ['דירוג', 'מסעדה עם דירוג גבוה', 'FORBIDDEN_WORD'],
    ['מחיר', 'מסעדה במחיר טוב', 'FORBIDDEN_WORD'],
    ['זול', 'מקום זול לאכול', 'FORBIDDEN_WORD'],
    ['יקר', 'מקום יקר ליד המלון', 'FORBIDDEN_WORD'],
    ['שעות', 'מסעדה עם שעות נוחות', 'FORBIDDEN_WORD'],
    ['פתוח', 'בית קפה פתוח ליד המלון', 'FORBIDDEN_WORD'],
    ['סגור', 'מוזיאון סגור ליד המלון', 'FORBIDDEN_WORD'],
    ['ביקורות', 'מסעדה עם ביקורות טובות', 'FORBIDDEN_WORD'],
    ['פרס', 'מסעדה שזכתה בפרס', 'FORBIDDEN_WORD'],
    ['שנת', 'מוזיאון מאז שנת הקמתו', 'FORBIDDEN_WORD'],
    ['English: best', 'the best cafe near the hotel', 'FORBIDDEN_WORD'],
    ['English: famous', 'מסעדה famous ליד המלון', 'FORBIDDEN_WORD'],
    ['English: popular', 'popular בית קפה', 'FORBIDDEN_WORD'],
    ['English: amazing', 'amazing מקום ליד המלון', 'FORBIDDEN_WORD'],
    ['mostly English', 'A small cafe near the hotel, ליד', 'NOT_HEBREW'],
  ])('rejects %s', (_label, text, expected) => {
    expect(reason(text)).toBe(expected);
  });
});
