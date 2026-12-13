import { useDroppable } from '@dnd-kit/core';
import { type ReactNode, useId, useRef, useState } from 'react';
import { CalendarIcon, ChevronLeftIcon } from '../icons/Icons';
import { activitiesText } from './labels';
import { SchedulePanel } from './SchedulePanel';
import { type DropData, useSchedule } from './schedule-context';

const COLLAPSED_KEY = 'trip-planner:schedule-collapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Where the schedule lives on wide screens (> 1100px): a sticky panel on the left that can
 * be collapsed (remembered). Phones use the trip's "לוז" tab instead (MobileTrip).
 */
export function ScheduleDock({ tripId }: { tripId: string }) {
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

/** The collapsed panel takes drops too (to the open day). */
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
