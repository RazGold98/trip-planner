import {
  buildMapsUrl,
  findUrls,
  MAPS_NAME_MAX,
  stripUnknownUrls,
} from '../src/telegram-agent/maps-link';

const query = (url: string, key: string) => new URL(url).searchParams.get(key);

describe('buildMapsUrl', () => {
  it('uses the Maps URLs search format with the name and the place id', () => {
    expect(buildMapsUrl({ placeId: 'ChIJ123_ab-C', name: 'Museo Fixture' })).toBe(
      'https://www.google.com/maps/search/?api=1&query=Museo%20Fixture&query_place_id=ChIJ123_ab-C',
    );
  });

  it('encodes Hebrew names', () => {
    const url = buildMapsUrl({ placeId: 'p1', name: 'קפה הפינה' });
    expect(url).toContain('query=%D7%A7%D7%A4%D7%94%20');
    expect(query(url, 'query')).toBe('קפה הפינה');
  });

  it('encodes & # ? and spaces so they cannot break the link', () => {
    const url = buildMapsUrl({ placeId: 'p1', name: 'Fish & Chips #1? Yes' });
    expect(url).toBe(
      'https://www.google.com/maps/search/?api=1&query=Fish%20%26%20Chips%20%231%3F%20Yes&query_place_id=p1',
    );
    expect(query(url, 'query')).toBe('Fish & Chips #1? Yes');
    expect(query(url, 'query_place_id')).toBe('p1');
  });

  it(`cuts very long names to ${MAPS_NAME_MAX} characters`, () => {
    const url = buildMapsUrl({ placeId: 'p1', name: 'א'.repeat(250) });
    expect(Array.from(query(url, 'query') ?? '')).toHaveLength(MAPS_NAME_MAX);
  });

  it('falls back to the place id alone when there is no name', () => {
    for (const name of [undefined, '', '   ']) {
      expect(buildMapsUrl({ placeId: 'ChIJabc', name })).toBe(
        'https://www.google.com/maps/search/?api=1&query=ChIJabc&query_place_id=ChIJabc',
      );
    }
  });
});

describe('stripUnknownUrls', () => {
  const allowed = buildMapsUrl({ placeId: 'p1', name: 'Fish & Chips' });

  it('keeps tool links exactly and removes any other link', () => {
    const text = `הנה הקישור:\n${allowed}\nוגם https://example.com/x ו-www.evil.com/a?b=1.`;
    const result = stripUnknownUrls(text, new Set([allowed]));
    expect(result.removed).toBe(2);
    expect(result.text).toContain(allowed);
    expect(result.text).not.toMatch(/example\.com|evil\.com/);
    expect(result.text.endsWith('ו-.')).toBe(true);
  });

  it('a link followed by punctuation still matches', () => {
    const result = stripUnknownUrls(`ראו ${allowed}.`, new Set([allowed]));
    expect(result).toEqual({ text: `ראו ${allowed}.`, removed: 0 });
  });

  it('a changed tool link (other id or extra text) is removed', () => {
    const forged = allowed.replace('p1', 'p2');
    expect(stripUnknownUrls(forged, new Set([allowed])).removed).toBe(1);
    expect(stripUnknownUrls(`${allowed}&x=1`, new Set([allowed])).removed).toBe(1);
  });

  it('findUrls lists http, https and www links', () => {
    expect(findUrls('a http://a.b/c, b https://x.y and www.z.com!')).toEqual([
      'http://a.b/c',
      'https://x.y',
      'www.z.com',
    ]);
  });
});
