import { useDroppable } from '@dnd-kit/core';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import { activitiesText } from './labels';
import { type DropData, useSchedule } from './schedule-context';

/**
 * One chip per day in a sideways row (each one a drop target, unless `droppable` is
 * false: a second row of chips, like the phone map's). Arrows move between days.
 */
export function DaySelector({
  counts,
  listId,
  droppable = true,
  stuck = false,
}: {
  counts: number[];
  listId: string;
  droppable?: boolean;
  /** A sticky row that is stuck at the top (it then shows a bottom line). */
  stuck?: boolean;
}) {
  const { days, activeDay, setActiveDay } = useSchedule();
  const rowRef = useRef<HTMLDivElement>(null);

  // Keep the selected day in view when the row scrolls (no page scroll otherwise).
  useEffect(() => {
    const row = rowRef.current;
    if (!row || row.scrollWidth <= row.clientWidth) return;
    row
      .querySelectorAll<HTMLElement>('[role="tab"]')
      [activeDay]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeDay, days.length]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // RTL: the next day is to the left.
    const step = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0;
    let next = activeDay + step;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = days.length - 1;
    else if (step === 0) return;
    event.preventDefault();
    next = (next + days.length) % days.length;
    setActiveDay(next);
    rowRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div
      ref={rowRef}
      className={`sp-tabs${stuck ? ' is-stuck' : ''}`}
      role="tablist"
      aria-label="ימי הטיול"
      onKeyDown={handleKeyDown}
    >
      {days.map((day) => (
        <DayChip
          key={day.index}
          dayIndex={day.index}
          label={day.label}
          date={day.date}
          count={counts[day.index] ?? 0}
          selected={day.index === activeDay}
          listId={listId}
          droppable={droppable}
          onSelect={() => setActiveDay(day.index)}
        />
      ))}
    </div>
  );
}

function DayChip(props: {
  dayIndex: number;
  label: string;
  date: string;
  count: number;
  selected: boolean;
  listId: string;
  droppable: boolean;
  onSelect: () => void;
}) {
  const { dragging } = useSchedule();
  const data: DropData = { kind: 'day', dayIndex: props.dayIndex };
  // Drop ids are unique: a row that takes no drops registers under its own id, disabled.
  const { setNodeRef, isOver } = useDroppable({
    id: props.droppable ? `day:${props.dayIndex}` : `${props.listId}:day:${props.dayIndex}`,
    data,
    disabled: !props.droppable,
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      role="tab"
      id={`${props.listId}-tab-${props.dayIndex}`}
      aria-selected={props.selected}
      aria-controls={props.listId}
      tabIndex={props.selected ? 0 : -1}
      className={`sp-tab${isOver && dragging ? ' is-over' : ''}`}
      title={props.label}
      onClick={props.onSelect}
    >
      {/* The day's activity count is for screen readers only (the trip length and the
          day's stops are shown elsewhere; a visible "· 6" also read reversed in RTL). */}
      <span className="sp-tab-label">יום {props.dayIndex + 1}</span>
      <span className="sp-tab-date">{props.date}</span>
      <span className="sr-only">, {activitiesText(props.count)}</span>
    </button>
  );
}
