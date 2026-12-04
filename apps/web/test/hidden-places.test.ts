import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hiddenPlacesText } from '../src/utils/hidden-places.ts';

describe('hiddenPlacesText', () => {
  it('shows nothing when no place was hidden (or for a bad count)', () => {
    assert.equal(hiddenPlacesText(0), null);
    assert.equal(hiddenPlacesText(-2), null);
    assert.equal(hiddenPlacesText(1.5), null);
    assert.equal(hiddenPlacesText(Number.NaN), null);
  });

  it('uses the singular for one place', () => {
    assert.equal(hiddenPlacesText(1), 'הוסתר מקום אחד שלא עבר אימות (סגור או ללא נתונים מספיקים)');
  });

  it('uses the plural with the number for more', () => {
    assert.equal(
      hiddenPlacesText(2),
      'הוסתרו 2 מקומות שלא עברו אימות (סגורים או ללא נתונים מספיקים)',
    );
    assert.equal(
      hiddenPlacesText(17),
      'הוסתרו 17 מקומות שלא עברו אימות (סגורים או ללא נתונים מספיקים)',
    );
  });
});
