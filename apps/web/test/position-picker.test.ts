import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pickerSlots, suggestTime } from '../src/utils/position-picker.ts';

describe('position picker: suggested time', () => {
  it('halfway between two timed neighbours, rounded to 15 minutes', () => {
    assert.equal(suggestTime('15:30', '17:30'), '16:30');
    assert.equal(suggestTime('09:30', '13:30'), '11:30');
    assert.equal(suggestTime('10:00', '10:50'), '10:30'); // 10:25 -> 10:30
    assert.equal(suggestTime('10:00', '10:40'), '10:15'); // 10:20 -> 10:15
  });

  it('only the one before has a time: an hour later, at most 23:45', () => {
    assert.equal(suggestTime('19:30'), '20:30');
    assert.equal(suggestTime('19:30', undefined), '20:30');
    assert.equal(suggestTime('23:00'), '23:45');
    assert.equal(suggestTime('23:50'), '23:45');
  });

  it('a later neighbour that is not later (unsorted) counts as no time after', () => {
    assert.equal(suggestTime('18:00', '09:00'), '19:00');
    assert.equal(suggestTime('18:00', '18:00'), '19:00');
  });

  it('none when the one before has no time', () => {
    assert.equal(suggestTime(undefined, '10:00'), undefined);
    assert.equal(suggestTime(), undefined);
    assert.equal(suggestTime('bad', '10:00'), undefined);
  });
});

describe('position picker: slots', () => {
  it('a slot before each entry and one at the end, with suggestions', () => {
    const slots = pickerSlots([{ time: '09:30' }, {}, { time: '15:30' }, { time: '17:30' }]);
    assert.deepEqual(
      slots.map((slot) => [slot.index, slot.atEnd, slot.suggested]),
      [
        [0, false, undefined],
        [1, false, '10:30'],
        [2, false, undefined],
        [3, false, '16:30'],
        [4, true, '18:30'],
      ],
    );
  });

  it('an empty day has only the end slot', () => {
    assert.deepEqual(pickerSlots([]), [{ index: 0, atEnd: true, suggested: undefined }]);
  });
});
