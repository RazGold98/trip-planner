import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { ReactNode, Ref } from 'react';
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
  /** "הוסף תחנה ליום 3" on the phone. */
  addLabel?: string;
  /** The map's numbers by entry key, shown on the rail (the phone). */
  numbers?: ReadonlyMap<string, number>;
  /** The phone: long press drags an entry. */
  longPress?: boolean;
  /** Shown instead of the hint for an empty day; then there is no add button either. */
  empty?: ReactNode;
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
  addLabel = 'הוסף תחנה ליום',
  numbers,
  longPress,
  empty,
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
      {list.length === 0 && empty ? (
        empty
      ) : list.length === 0 ? (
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
                number={numbers?.get(entryKey(item))}
                longPress={longPress}
                onOpen={onOpen}
              />
            ))}
          </ol>
        </SortableContext>
      )}
      {!(list.length === 0 && empty) && (
        <button ref={addStopRef} type="button" className="tl-add" onClick={onAddStop}>
          <span className="tl-add-icon" aria-hidden="true">
            <PlusIcon size={16} />
          </span>
          {addLabel}
        </button>
      )}
    </div>
  );
}
