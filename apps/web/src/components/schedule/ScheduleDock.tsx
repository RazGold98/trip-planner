import { useDroppable } from '@dnd-kit/core';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarIcon, ChevronLeftIcon } from '../icons/Icons';
import { activitiesText } from './labels';
import { SchedulePanel } from './SchedulePanel';
import { type DropData, useSchedule } from './schedule-context';
import { NARROW_QUERY, useMediaQuery } from './useMediaQuery';

const COLLAPSED_KEY = 'trip-planner:schedule-collapsed';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Where the schedule lives: a sticky panel on the left on wide screens (can be collapsed,
 * remembered), a bottom drawer opened by a floating "הלוז שלי" button below 1100px.
 */
export function ScheduleDock({ tripId }: { tripId: string }) {
  const narrow = useMediaQuery(NARROW_QUERY);
  return narrow ? <MobileSchedule tripId={tripId} /> : <DesktopSchedule tripId={tripId} />;
}

function DesktopSchedule({ tripId }: { tripId: string }) {
  const { items } = useSchedule();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const expandRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const titleId = useId();

  function update(next: boolean) {
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // Private mode: the choice lasts until reload.
    }
    // Keep keyboard focus on the control that replaced the clicked one.
    requestAnimationFrame(() => {
      if (next) expandRef.current?.focus();
      else panelRef.current?.querySelector<HTMLElement>('.sp-header .sp-icon-btn')?.focus();
    });
  }

  if (collapsed) {
    return (
      <aside className="schedule-dock is-collapsed" aria-label="הלוז שלי">
        <CollapsedDrop>
          <button
            ref={expandRef}
            type="button"
            className="schedule-expand"
            aria-expanded={false}
            onClick={() => update(false)}
          >
            <ChevronLeftIcon size={18} className="schedule-expand-chevron" />
            <CalendarIcon size={18} />
            <span className="schedule-expand-label">הלוז שלי</span>
            <span className="schedule-count" aria-hidden="true">
              {items.length}
            </span>
            <span className="sr-only">, {activitiesText(items.length)}</span>
          </button>
        </CollapsedDrop>
      </aside>
    );
  }

  return (
    <aside ref={panelRef} className="schedule-dock card" aria-labelledby={titleId}>
      <SchedulePanel
        tripId={tripId}
        titleId={titleId}
        hideLabel="כיווץ הלוז"
        onHide={() => update(true)}
      />
    </aside>
  );
}

/** The collapsed panel and the floating button take drops too (to the open day). */
function CollapsedDrop({ children }: { children: ReactNode }) {
  const { dragging } = useSchedule();
  const data: DropData = { kind: 'fab' };
  const { setNodeRef, isOver } = useDroppable({ id: 'fab', data });
  return (
    <div ref={setNodeRef} className={`schedule-fab-drop${isOver && dragging ? ' is-over' : ''}`}>
      {children}
    </div>
  );
}

function MobileSchedule({ tripId }: { tripId: string }) {
  const { items } = useSchedule();
  const [open, setOpen] = useState(false);
  const fabRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <CollapsedDrop>
        <button
          ref={fabRef}
          type="button"
          className="schedule-fab"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          <CalendarIcon size={18} />
          הלוז שלי
          <span className="schedule-count" aria-hidden="true">
            {items.length}
          </span>
          <span className="sr-only">, {activitiesText(items.length)}</span>
        </button>
      </CollapsedDrop>
      {open && (
        <ScheduleDrawer
          tripId={tripId}
          onClose={() => {
            setOpen(false);
            // Back to the button that opened it (also after a tap, which may not focus it).
            requestAnimationFrame(() => fabRef.current?.focus());
          }}
        />
      )}
    </>
  );
}

/** Bottom sheet dialog: focus in and trapped, Escape / backdrop close, focus back to the button. */
function ScheduleDrawer({ tripId, onClose }: { tripId: string; onClose: () => void }) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    sheetRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keys from a dialog opened above the drawer (details) are not ours.
    if (!sheetRef.current?.contains(event.target as Node)) return;
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === sheetRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="schedule-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className="schedule-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <span className="schedule-sheet-grip" aria-hidden="true" />
        <SchedulePanel tripId={tripId} titleId={titleId} hideLabel="סגירת הלוז" onHide={onClose} />
      </div>
    </div>,
    document.body,
  );
}
