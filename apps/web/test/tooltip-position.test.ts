import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { placeTooltip } from '../src/utils/tooltip-position.ts';

const viewport = { width: 360, height: 640 };
const tip = { width: 200, height: 60 };

describe('placeTooltip', () => {
  it('centers the box above the badge when there is room', () => {
    const p = placeTooltip({ top: 300, left: 130, width: 100, height: 24 }, tip, viewport);
    assert.equal(p.side, 'top');
    assert.equal(p.top, 300 - 8 - 60);
    assert.equal(p.left, 180 - 100);
    assert.equal(p.arrowLeft, 100);
  });

  it('flips below when there is no room above', () => {
    const p = placeTooltip({ top: 20, left: 130, width: 100, height: 24 }, tip, viewport);
    assert.equal(p.side, 'bottom');
    assert.equal(p.top, 20 + 24 + 8);
  });

  it('stays above when neither side fits but above has more room', () => {
    const small = { width: 360, height: 100 };
    const p = placeTooltip({ top: 60, left: 100, width: 50, height: 20 }, tip, small);
    assert.equal(p.side, 'top');
    assert.ok(p.top >= 8);
  });

  it('shifts sideways to stay inside the screen, keeping the arrow on the badge', () => {
    const right = placeTooltip({ top: 300, left: 320, width: 30, height: 24 }, tip, viewport);
    assert.equal(right.left, 360 - 8 - 200);
    assert.equal(right.arrowLeft, 335 - 152);

    const left = placeTooltip({ top: 300, left: 2, width: 30, height: 24 }, tip, viewport);
    assert.equal(left.left, 8);
    assert.equal(left.arrowLeft, 10);
  });

  it('never puts the box left of the margin, even when it is wider than the screen', () => {
    const p = placeTooltip(
      { top: 300, left: 100, width: 50, height: 20 },
      { width: 500, height: 40 },
      viewport,
    );
    assert.equal(p.left, 8);
  });
});
