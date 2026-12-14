import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  interestGroups,
  interestLabel,
  placeKindLabel,
  purposeLabel,
  RESTAURANT_SUBCATEGORY_ORDER,
} from '../src/i18n/trip-labels.ts';

describe('trip labels', () => {
  it('the new purposes have Hebrew labels', () => {
    assert.equal(purposeLabel('friends'), 'חברים');
    assert.equal(purposeLabel('solo'), 'לבד');
  });

  it('existing purposes keep their labels (friends_party_trip is separate)', () => {
    assert.equal(purposeLabel('couples_getaway'), 'חופשה זוגית');
    assert.equal(purposeLabel('family'), 'משפחה');
    assert.equal(purposeLabel('friends_party_trip'), 'טיול חברים למסיבות');
  });

  it('an unknown key falls back to the raw key', () => {
    assert.equal(purposeLabel('skydiving'), 'skydiving');
    assert.equal(interestLabel('golf'), 'golf');
  });
});

describe('place kind labels (the timeline meta line)', () => {
  it('a restaurant is named by its cuisine', () => {
    assert.equal(placeKindLabel('restaurants', 'italian'), 'מסעדה איטלקית');
    assert.equal(placeKindLabel('restaurants', 'american'), 'מסעדה אמריקאית');
    assert.equal(placeKindLabel('restaurants', 'sushi'), 'מסעדת סושי');
  });

  it('a restaurant without a known cuisine is "מסעדה"', () => {
    assert.equal(placeKindLabel('restaurants'), 'מסעדה');
    assert.equal(placeKindLabel('restaurants', 'martian'), 'מסעדה');
  });

  it('other places get a singular label; a cuisine is ignored outside restaurants', () => {
    assert.equal(placeKindLabel('coffee_and_cafes'), 'בית קפה');
    assert.equal(placeKindLabel('bars_and_cocktails'), 'בר');
    assert.equal(placeKindLabel('museums'), 'מוזיאון');
    assert.equal(placeKindLabel('museums', 'italian'), 'מוזיאון');
  });

  it('every interest and every cuisine has its own label (never the raw key)', () => {
    for (const interest of interestGroups.flatMap((group) => group.interests)) {
      assert.notEqual(placeKindLabel(interest), interest, interest);
    }
    for (const cuisine of RESTAURANT_SUBCATEGORY_ORDER) {
      assert.notEqual(placeKindLabel('restaurants', cuisine), 'מסעדה', cuisine);
    }
  });

  it('an unknown category falls back to the raw key', () => {
    assert.equal(placeKindLabel('no_such_interest'), 'no_such_interest');
  });
});
