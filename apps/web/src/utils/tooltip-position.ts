export type Rect = { top: number; left: number; width: number; height: number };
export type Size = { width: number; height: number };

export type TooltipPlacement = {
  top: number;
  left: number;
  /** Above the badge (default), or below when there is no room above. */
  side: 'top' | 'bottom';
  /** Arrow position from the tooltip's left edge, pointing at the badge's center. */
  arrowLeft: number;
};

/**
 * Where to put a tooltip (viewport coordinates, for position: fixed): centered above
 * the anchor; below it when it does not fit above but fits below (or has more room
 * there); shifted sideways so it stays at least `margin` px inside the viewport.
 */
export function placeTooltip(
  anchor: Rect,
  tip: Size,
  viewport: Size,
  gap = 8,
  margin = 8,
): TooltipPlacement {
  const roomAbove = anchor.top - gap - margin;
  const roomBelow = viewport.height - (anchor.top + anchor.height) - gap - margin;
  const side: 'top' | 'bottom' =
    tip.height <= roomAbove || roomAbove >= roomBelow ? 'top' : 'bottom';

  const rawTop = side === 'top' ? anchor.top - gap - tip.height : anchor.top + anchor.height + gap;
  const top = clamp(rawTop, margin, Math.max(margin, viewport.height - margin - tip.height));

  const center = anchor.left + anchor.width / 2;
  const left = clamp(
    center - tip.width / 2,
    margin,
    Math.max(margin, viewport.width - margin - tip.width),
  );

  const arrowLeft = clamp(center - left, 10, Math.max(10, tip.width - 10));
  return { top, left, side, arrowLeft };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
