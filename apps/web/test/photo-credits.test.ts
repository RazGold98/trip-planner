import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { describe, it } from 'node:test';
import { HERO_CREDIT, isCreditShown, TRIP_FORM_CREDIT } from '../src/landing/hero-credit.ts';

describe('photo credits', () => {
  it('the trip form background has a complete Pexels credit', () => {
    assert.match(TRIP_FORM_CREDIT.text, /Stephen Leonardi/);
    assert.match(TRIP_FORM_CREDIT.text, /Pexels/);
    assert.match(TRIP_FORM_CREDIT.url, /^https:\/\/www\.pexels\.com\/photo\/38247075\/$/);
    assert.equal(TRIP_FORM_CREDIT.license, 'Pexels License');
    assert.equal(isCreditShown(TRIP_FORM_CREDIT), true);
    assert.equal(isCreditShown(HERO_CREDIT), true);
  });

  it('hides a credit without text or without an https link', () => {
    assert.equal(isCreditShown({ ...TRIP_FORM_CREDIT, text: '  ' }), false);
    assert.equal(isCreditShown({ ...TRIP_FORM_CREDIT, url: '' }), false);
    assert.equal(isCreditShown({ ...TRIP_FORM_CREDIT, url: 'http://www.pexels.com/x' }), false);
    assert.equal(isCreditShown({ ...TRIP_FORM_CREDIT, url: 'javascript:alert(1)' }), false);
  });

  it('the background files exist and stay small', () => {
    for (const [file, max] of [
      ['public/backgrounds/trip-form.jpg', 450_000],
      ['public/backgrounds/trip-form.webp', 450_000],
    ] as const) {
      const url = new URL(`../${file}`, import.meta.url);
      assert.ok(existsSync(url), `${file} is missing`);
      assert.ok(statSync(url).size < max, `${file} is over ${max} bytes`);
    }
  });
});
