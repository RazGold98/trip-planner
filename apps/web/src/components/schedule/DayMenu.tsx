import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { MAX_ITEMS_PER_DAY } from '../../utils/schedule';
import type { TripDay } from '../../utils/trip-days';

type Props = {
  /** The button's content. */
  children: ReactNode;
  /** The button's id (to focus it from outside). */
  id?: string;
  /** The button's accessible name, when its content is not enough. */
  ariaLabel?: string;
  className: string;
  days: TripDay[];
  counts: number[];
  /** A day that cannot be picked (the item's current day). */
  currentDay?: number;
  /** The day focused first when the list opens (the schedule's selected day). */
  focusDay?: number;
  disabled?: boolean;
  onPick: (dayIndex: number) => void;
};

/**
 * A button that opens a list of the trip's days. The list is fixed to the viewport in a
 * portal (no scrolling list can clip it); arrows move, Enter picks, Escape or Tab closes.
 */
export function DayMenu({
  id,
  children,
  ariaLabel,
  className,
  days,
  counts,
  currentDay,
  focusDay,
  disabled,
  onPick,
}: Props) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  // Next to the button (below, or above when there is no room), inside the viewport.
  useLayoutEffect(() => {
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!open || !button || !menu) return;
    const rect = button.getBoundingClientRect();
    const margin = 8;
    const height = menu.offsetHeight;
    const width = menu.offsetWidth;
    const below = rect.bottom + 4 + height <= window.innerHeight - margin;
    const top = below ? rect.bottom + 4 : Math.max(margin, rect.top - 4 - height);
    // RTL: line up the right edges.
    const left = Math.min(Math.max(margin, rect.right - width), window.innerWidth - width - margin);
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    const preferred =
      focusDay === undefined
        ? null
        : menu.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]:not(:disabled)`);
    (preferred ?? menu.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
    // Only when the list opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  function closeAndFocus() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLUListElement>) {
    // Keys stay in the menu (a dialog around it must not act on them).
    event.stopPropagation();
    if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      closeAndFocus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const options = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [],
    );
    if (options.length === 0) return;
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? options.length - 1
          : (at + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next].focus();
  }

  return (
    <>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        className={className}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children}
      </button>
      {open &&
        createPortal(
          <ul
            ref={menuRef}
            id={menuId}
            className="day-menu"
            role="menu"
            dir="rtl"
            aria-label="בחירת יום"
            onKeyDown={handleMenuKeyDown}
          >
            {days.map((day) => {
              const count = counts[day.index] ?? 0;
              const full = count >= MAX_ITEMS_PER_DAY;
              const current = day.index === currentDay;
              return (
                <li key={day.index} role="none">
                  <button
                    type="button"
                    role="menuitem"
                    data-day={day.index}
                    className={`day-menu-item${day.index === focusDay ? ' is-selected-day' : ''}`}
                    disabled={full || current}
                    onClick={() => {
                      closeAndFocus();
                      onPick(day.index);
                    }}
                  >
                    <span>{day.label}</span>
                    <span className="day-menu-count">
                      {current ? 'היום הנוכחי' : full ? 'מלא' : `${count} פעילויות`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </>
  );
}
