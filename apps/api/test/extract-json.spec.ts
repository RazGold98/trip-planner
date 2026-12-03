/** extractJson (src/llm/utils/extract-json.ts): the JSON inside an LLM answer, or null. */
import { extractJson } from '../src/llm/utils/extract-json';

describe('extractJson', () => {
  it('parses plain JSON', () => {
    expect(extractJson('{"city":"Prague","days":3}')).toEqual({ city: 'Prague', days: 3 });
  });

  it('parses JSON inside a ```json fence', () => {
    expect(extractJson('```json\n{"items":[1,2,3]}\n```')).toEqual({ items: [1, 2, 3] });
  });

  it('parses JSON with text before and after it', () => {
    expect(
      extractJson('Sure! Here is the plan: {"day":1,"stops":{"a":"x"}} Have a nice trip.'),
    ).toEqual({ day: 1, stops: { a: 'x' } });
  });

  it('returns null for broken JSON', () => {
    expect(extractJson('{"city": "Prague", "days": ')).toBeNull();
  });

  it('returns null for an empty string', () => {
    expect(extractJson('')).toBeNull();
  });

  it('returns null for whitespace only and for a valid JSON null', () => {
    expect(extractJson('   \n\t ')).toBeNull();
    expect(extractJson('null')).toBeNull();
  });

  it('parses a JSON array, plain or inside text', () => {
    expect(extractJson('[1, {"a": 2}]')).toEqual([1, { a: 2 }]);
    expect(extractJson('The list: [1, 2, 3] as asked.')).toEqual([1, 2, 3]);
  });

  it('parses a plain ``` fence without a language', () => {
    expect(extractJson('Result:\n```\n{"ok": true}\n```')).toEqual({ ok: true });
  });

  it('keeps nested objects and braces inside strings', () => {
    expect(
      extractJson(
        'Answer: {"note": "use {curly} and } braces", "inner": {"deep": {"x": [1]}}} end',
      ),
    ).toEqual({ note: 'use {curly} and } braces', inner: { deep: { x: [1] } } });
  });

  it('parses JSON with Hebrew text around it', () => {
    expect(extractJson('הנה התוכנית: {"עיר": "פראג", "ימים": 3} נסיעה טובה!')).toEqual({
      עיר: 'פראג',
      ימים: 3,
    });
  });

  describe('two JSON objects in the text', () => {
    it('returns the first fence when it is valid', () => {
      expect(extractJson('```json\n{"first": 1}\n```\nand\n```json\n{"second": 2}\n```')).toEqual({
        first: 1,
      });
    });

    it('prefers the fence over a bare object before it', () => {
      expect(extractJson('Draft {"draft": true}\n```json\n{"final": true}\n```')).toEqual({
        final: true,
      });
    });

    it('without fences uses the outer span, which holds both objects and so is not valid JSON', () => {
      expect(extractJson('{"a": 1} and {"b": 2}')).toBeNull();
    });

    it('without fences returns the outer span when it is one valid object', () => {
      expect(extractJson('Here: {"a": {"b": 2}, "c": {"d": 4}} done')).toEqual({
        a: { b: 2 },
        c: { d: 4 },
      });
    });
  });
});
