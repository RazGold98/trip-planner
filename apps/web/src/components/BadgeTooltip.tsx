import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { placeTooltip } from '../utils/tooltip-position';
import './BadgeTooltip.css';

type Props = {
  /** The explanation shown in the tooltip. */
  text: string;
  /** Class of the badge itself (its existing look). */
  className: string;
  children: ReactNode;
};

/**
 * A badge with an explanation box: opens on mouse hover, keyboard focus or a tap;
 * closes on mouse leave, blur, Escape or a tap elsewhere. The box is rendered in a
 * portal with fixed positioning, so no card or list can clip it, and is placed above
 * the badge (below, or shifted sideways, when there is no room).
 */
export function BadgeTooltip({ text, className, children }: Props) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const pointerType = useRef<string>('mouse');
  const [open, setOpen] = useState(false);

  const close = useCallback(() => setOpen(false), []);

  // Position directly on the element (no state), before paint.
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    const tip = tipRef.current;
    if (!open || !anchor || !tip) return;
    const rect = anchor.getBoundingClientRect();
    const place = placeTooltip(
      { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
      { width: tip.offsetWidth, height: tip.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
    );
    tip.style.top = `${place.top}px`;
    tip.style.left = `${place.left}px`;
    tip.style.setProperty('--arrow-left', `${place.arrowLeft}px`);
    tip.dataset.side = place.side;
  }, [open]);

  // While open: Escape, a tap/click elsewhere, scrolling or resizing closes it.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    const onPointerDown = (event: globalThis.PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [open, close]);

  return (
    <>
      <span
        ref={anchorRef}
        className={`${className} badge-tooltip-anchor`}
        tabIndex={0}
        aria-describedby={id}
        onPointerDown={(event: PointerEvent) => {
          pointerType.current = event.pointerType;
        }}
        onPointerEnter={(event: PointerEvent) => {
          if (event.pointerType === 'mouse') setOpen(true);
        }}
        onPointerLeave={(event: PointerEvent) => {
          if (event.pointerType === 'mouse') setOpen(false);
        }}
        onClick={() => {
          // Touch and pen have no hover: a tap toggles.
          if (pointerType.current !== 'mouse') setOpen((current) => !current);
        }}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === 'Escape') close();
        }}
      >
        {children}
      </span>
      {createPortal(
        // Always in the DOM (hidden when closed) so aria-describedby always resolves.
        <span
          ref={tipRef}
          id={id}
          role="tooltip"
          dir="rtl"
          className={`badge-tooltip${open ? ' is-open' : ''}`}
        >
          {text}
        </span>,
        document.body,
      )}
    </>
  );
}
