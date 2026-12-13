import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { Ref } from 'react';
import { BUILD_TEXTS } from '../../utils/build-schedule';
import { phaseStarts } from '../../utils/day-summary';
import { entryKey, type ScheduleEntry } from '../../utils/schedule';
import { PlusIcon } from '../icons/Icons';
import { type DropData, useSchedule } from './schedule-context';
import { TimelineEntry } from './TimelineEntry';

type Props = {
  id: string;
  dayIndex: number;
  list: ScheduleEntry[];
  tripId: string;
  editing: boolean;
  onOpen: (key: string, trigger: HTMLButtonElement) => void;
  /** "הוסף תחנה ליום": takes the user to the attractions bank. */
  onAddStop: () => void;
  addStopRef?: Ref<HTMLButtonElement>;
};

/** The selected day as one continuous timeline (also the drop area for bank cards). */
export function ItineraryTimeline({
  id,
  dayIndex,
  list,
  tripId,
  editing,
  onOpen,
  onAddStop,
  addStopRef,
}: Props) {
  const { dragging } = useSchedule();
  const data: DropData = { kind: 'list', dayIndex };
  const { setNodeRef, isOver } = useDroppable({ id: `list:${dayIndex}`, data });
  const ids = list.map((item) => `item:${entryKey(item)}`);
  // No phase labels while reordering (they would travel with the dragged entry).
  const phases = editing ? new Map() : phaseStarts(list);

  return (
    <div
      ref={setNodeRef}
      id={id}
      role="tabpanel"
      aria-labelledby={`${id}-tab-${dayIndex}`}
      className={`sp-drop${dragging ? ' is-dragging' : ''}${isOver && dragging ? ' is-over' : ''}`}
    >
      {list.length === 0 ? (
        <p className="sp-empty">
          גררו לכאן מקומות מהבנק, או הוסיפו בלוק כמו מנוחה או הגעה מהשדה. {BUILD_TEXTS.emptyHint}
        </p>
      ) : (
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="tl-list">
            {list.map((item, index) => (
              <TimelineEntry
                key={entryKey(item)}
                item={item}
                position={index + 1}
                tripId={tripId}
                editing={editing}
                phase={phases.get(index)}
                onOpen={onOpen}
              />
            ))}
          </ol>
        </SortableContext>
      )}
      <button ref={addStopRef} type="button" className="tl-add" onClick={onAddStop}>
        <span className="tl-add-icon" aria-hidden="true">
          <PlusIcon size={16} />
        </span>
        הוסף תחנה ליום
      </button>
    </div>
  );
}
