import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { knownPlacePeriods, subscribeKnownPeriods } from '../../api/place-details';
import type { Place } from '../../api/trips';
import { formatDistance } from '../../utils/format';
import { isClosedAtItem } from '../../utils/opening-hours';
import { mapsUrl } from '../../utils/places';
import {
  blockLabel,
  type BlockType,
  blockTitle,
  cleanBlockTitle,
  MAX_BLOCK_TITLE_LENGTH,
} from '../../utils/blocks';
import {
  dayCounts,
  dayItems,
  entryKey,
  MAX_NOTE_LENGTH,
  MISSING_PLACE_TEXTS,
  type ScheduleEntry,
} from '../../utils/schedule';
import { BUILD_TEXTS } from '../../utils/build-schedule';
import { CategoryDot } from '../CategoryDot';
import { focusDayMapEntry, useDayMapFocus } from '../daymap/day-map-store';
import { PlaceDetailsDialog } from '../PlaceDetailsDialog';
import { CalendarIcon, CloseIcon, NoteIcon, TrashIcon } from '../icons/Icons';
import { BlockIcon } from './BlockIcon';
import { BuildSchedule } from './BuildSchedule';
import { DayMenu } from './DayMenu';
import { TelegramReadyButton } from './TelegramReady';
import { activitiesText } from './labels';
import { type DragData, type DropData, useSchedule } from './schedule-context';

type Props = {
  tripId: string;
  /** Collapse (desktop) or close (mobile drawer). */
  onHide: () => void;
  hideLabel: string;
  titleId?: string;
};

/** The schedule: day tabs, the day's list (sortable), and the save status. */
export function SchedulePanel({ tripId, onHide, hideLabel, titleId }: Props) {
  const schedule = useSchedule();
  const fallbackTitleId = useId();
  const listId = useId();
  const [opened, setOpened] = useState<{ place: Place; item: ScheduleEntry } | null>(null);
  const { days, activeDay, items } = schedule;
  const counts = dayCounts(items, days.length);
  const list = dayItems(items, activeDay);
  const timedCount = list.filter((item) => item.time).length;
  const day = days[activeDay];

  return (
    <div className="sp" dir="rtl">
      <header className="sp-header">
        <div>
          <h2 id={titleId ?? fallbackTitleId} className="sp-title">
            הלוז שלי
          </h2>
          <p className="sp-subtitle">{activitiesText(items.length)}</p>
        </div>
        <button type="button" className="sp-icon-btn" aria-label={hideLabel} onClick={onHide}>
          <CloseIcon size={18} />
        </button>
      </header>

      {schedule.droppedCount > 0 && (
        <p className="sp-notice" role="status">
          <CalendarIcon size={16} className="sp-notice-icon" />
          <span>
            {schedule.droppedCount === 1
              ? 'פעילות אחת הוסרה כי היום שלה כבר לא בטיול'
              : `${schedule.droppedCount} פעילויות הוסרו כי הימים שלהן כבר לא בטיול`}
          </span>
          <button
            type="button"
            className="sp-icon-btn sp-notice-close"
            aria-label="סגירת ההודעה"
            onClick={schedule.dismissDropped}
          >
            <CloseIcon size={14} />
          </button>
        </p>
      )}

      {schedule.status === 'ready' && <BuildSchedule />}

      {schedule.status === 'loading' && (
        <div className="sp-body" role="status">
          <span className="sr-only">טוען את הלוז…</span>
          <div className="sp-tabs" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton sp-tab-skeleton" />
            ))}
          </div>
          <ul className="sp-list" aria-hidden="true">
            {[0, 1].map((i) => (
              <li key={i} className="sp-row sp-row-skeleton">
                <span className="skeleton skeleton-line" style={{ width: '60%' }} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {schedule.status === 'error' && (
        <div className="sp-body sp-load-error">
          <p>טעינת הלוז נכשלה</p>
          <button type="button" className="btn btn-sm btn-secondary" onClick={schedule.reload}>
            נסה שוב
          </button>
        </div>
      )}

      {schedule.status === 'ready' && day && (
        <div className="sp-body">
          <DayTabs counts={counts} listId={listId} />
          <div className="sp-day-head">
            <h3 className="sp-day-title">{day.label}</h3>
            {list.length > 1 && (
              <button
                type="button"
                className="btn btn-sm btn-ghost sp-sort"
                disabled={timedCount === 0}
                title={timedCount === 0 ? 'הוסיפו שעה לפחות לפעילות אחת' : undefined}
                onClick={() => schedule.sortByTime(activeDay)}
              >
                סדר לפי שעה
              </button>
            )}
          </div>
          <DayList
            id={listId}
            dayIndex={activeDay}
            list={list}
            counts={counts}
            tripId={tripId}
            onOpen={(place, item) => setOpened({ place, item })}
          />
          <BlockButtons />
        </div>
      )}

      <footer className="sp-footer">
        <SaveStatus />
        <TelegramReadyButton tripId={tripId} />
      </footer>

      {opened && (
        <PlaceDetailsDialog
          tripId={tripId}
          place={opened.place}
          mapUrl={mapsUrl(opened.place)}
          scheduled={
            days[opened.item.dayIndex]
              ? { isoDate: days[opened.item.dayIndex].iso, time: opened.item.time }
              : undefined
          }
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}

function SaveStatus() {
  const { saveStatus, retrySave } = useSchedule();
  if (saveStatus === 'failed') {
    return (
      <p className="sp-save sp-save-failed" role="alert">
        <button type="button" className="sp-retry" onClick={retrySave}>
          השמירה נכשלה, נסה שוב
        </button>
      </p>
    );
  }
  return (
    <p className="sp-save" role="status">
      {saveStatus === 'saving' ? 'שומר...' : saveStatus === 'saved' ? 'נשמר' : ''}
    </p>
  );
}

/** One tab per day (a drop target too). Arrows move between tabs. */
function DayTabs({ counts, listId }: { counts: number[]; listId: string }) {
  const { days, activeDay, setActiveDay } = useSchedule();
  const tabsRef = useRef<HTMLDivElement>(null);
  // Up to 4 days share the width equally; more scroll sideways (with a fade hint).
  const scrolls = days.length > 4;

  // Keep the selected day in view when the row scrolls (no page scroll otherwise).
  useEffect(() => {
    const row = tabsRef.current;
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
    tabsRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  return (
    <div
      ref={tabsRef}
      className={`sp-tabs ${scrolls ? 'is-scrolling' : 'is-fit'}`}
      style={scrolls ? undefined : ({ '--days': days.length } as CSSProperties)}
      role="tablist"
      aria-label="ימי הטיול"
      onKeyDown={handleKeyDown}
    >
      {days.map((day) => (
        <DayTab
          key={day.index}
          dayIndex={day.index}
          label={day.label}
          date={day.date}
          count={counts[day.index] ?? 0}
          selected={day.index === activeDay}
          listId={listId}
          onSelect={() => setActiveDay(day.index)}
        />
      ))}
    </div>
  );
}

function DayTab(props: {
  dayIndex: number;
  label: string;
  date: string;
  count: number;
  selected: boolean;
  listId: string;
  onSelect: () => void;
}) {
  const { dragging } = useSchedule();
  const data: DropData = { kind: 'day', dayIndex: props.dayIndex };
  const { setNodeRef, isOver } = useDroppable({ id: `day:${props.dayIndex}`, data });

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
      <span className="sp-tab-label">
        יום {props.dayIndex + 1}
        <span className="sp-tab-count" aria-hidden="true">
          {props.count}
        </span>
      </span>
      <span className="sp-tab-date">{props.date}</span>
      <span className="sr-only">, {activitiesText(props.count)}</span>
    </button>
  );
}

function DayList(props: {
  id: string;
  dayIndex: number;
  list: ScheduleEntry[];
  counts: number[];
  tripId: string;
  onOpen: (place: Place, item: ScheduleEntry) => void;
}) {
  const { dragging } = useSchedule();
  const data: DropData = { kind: 'list', dayIndex: props.dayIndex };
  const { setNodeRef, isOver } = useDroppable({ id: `list:${props.dayIndex}`, data });
  const ids = props.list.map((item) => `item:${entryKey(item)}`);

  return (
    <div
      ref={setNodeRef}
      id={props.id}
      role="tabpanel"
      aria-labelledby={`${props.id}-tab-${props.dayIndex}`}
      className={`sp-drop${dragging ? ' is-dragging' : ''}${isOver && dragging ? ' is-over' : ''}`}
    >
      {props.list.length === 0 ? (
        <p className="sp-empty">
          גררו לכאן אטרקציות מהבנק או לחצו הוסף ליום. אפשר גם להוסיף בלוקים כמו מנוחה או הגעה מהשדה.{' '}
          {BUILD_TEXTS.emptyHint}
        </p>
      ) : (
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="sp-list">
            {props.list.map((item, index) => (
              <ScheduleRow
                key={entryKey(item)}
                item={item}
                position={index + 1}
                counts={props.counts}
                tripId={props.tripId}
                onOpen={props.onOpen}
              />
            ))}
          </ol>
        </SortableContext>
      )}
    </div>
  );
}

function ScheduleRow(props: {
  item: ScheduleEntry;
  position: number;
  counts: number[];
  tripId: string;
  onOpen: (place: Place, item: ScheduleEntry) => void;
}) {
  const { item } = props;
  const schedule = useSchedule();
  // Hours only from place windows already opened in this visit (never a new request).
  const periods = useSyncExternalStore(subscribeKnownPeriods, () =>
    item.kind === 'place' ? knownPlacePeriods(props.tripId, item.placeId) : undefined,
  );
  const closedThen = isClosedAtItem(periods, schedule.days[item.dayIndex]?.iso, item.time);
  const key = entryKey(item);
  const place = item.kind === 'place' ? schedule.places.get(item.placeId) : undefined;
  const missing = item.kind === 'place' ? schedule.missing.get(item.placeId) : undefined;
  const name =
    item.kind === 'block'
      ? blockTitle(item)
      : (place?.name ?? (missing === 'unavailable' ? MISSING_PLACE_TEXTS.unavailable : 'פעילות'));
  const data: DragData = { kind: 'item', key, dayIndex: item.dayIndex };
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id: `item:${key}`, data: { ...data } as DragData & DropData });
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note));
  const [timeOpen, setTimeOpen] = useState(false);
  const noteId = useId();
  // A card dragged from the bank onto this row goes in before it.
  const showDropLine = isOver && schedule.dragging?.kind === 'bank';
  // Picked on the day map: highlighted and brought into view.
  const mapFocus = useDayMapFocus();
  const mapPicked = mapFocus?.from === 'map' && mapFocus.key === key;
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (mapPicked) rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mapPicked, mapFocus?.seq]);

  return (
    <li
      ref={(element) => {
        setNodeRef(element);
        rowRef.current = element;
      }}
      className={`sp-row${item.kind === 'block' ? ' sp-row-block' : ''}${isDragging ? ' is-dragging' : ''}${showDropLine ? ' is-drop-target' : ''}${mapPicked ? ' is-map-picked' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <div className="sp-row-main">
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="sp-handle"
          {...attributes}
          {...listeners}
          aria-label={`גרירה: ${name} (מקום ${props.position})`}
        >
          <GripIcon />
        </button>

        {item.kind === 'block' ? (
          <>
            <span className="sp-block-icon">
              <BlockIcon type={item.blockType} size={15} />
            </span>
            {item.blockType === 'CUSTOM' ? (
              <EditableTitle title={name} onSave={(title) => schedule.setTitle(key, title)} />
            ) : (
              <span className="sp-block-title">{name}</span>
            )}
          </>
        ) : place ? (
          <>
            <CategoryDot category={place.category} />
            <button
              type="button"
              className="sp-name"
              dir="auto"
              aria-haspopup="dialog"
              onClick={() => {
                // The day map (when shown) centers on it.
                focusDayMapEntry(key, 'panel');
                props.onOpen(place, item);
              }}
            >
              {place.name}
            </button>
            {closedThen && (
              <span
                className="sp-closed"
                role="img"
                aria-label="סגור בשעה הזו"
                title="סגור בשעה הזו"
              >
                !
              </span>
            )}
            <span className="sp-distance">{formatDistance(place.distanceMeters)}</span>
          </>
        ) : missing ? (
          <span className="sp-missing">{MISSING_PLACE_TEXTS[missing]}</span>
        ) : (
          <span className="sp-resolving" role="status">
            <span className="sr-only">טוען את פרטי המקום…</span>
            <span className="skeleton skeleton-line" aria-hidden="true" />
          </span>
        )}

        <button
          type="button"
          className="sp-icon-btn sp-remove"
          aria-label={`הסר את ${name} מהלוז`}
          onClick={() => schedule.remove(key)}
        >
          <TrashIcon size={16} />
        </button>
      </div>

      {/* A place that is gone (or could not load) offers only removing it. */}
      {!missing && (
        <div className="sp-row-tools">
          {timeOpen || item.time ? (
            <label className="sp-time">
              <span className="sr-only">שעה ל{name}</span>
              <input
                type="time"
                value={item.time ?? ''}
                // Focus only when opened by the "הוסף שעה" button.
                autoFocus={timeOpen && !item.time}
                onChange={(event) => schedule.setTime(key, event.target.value || undefined)}
                onBlur={() => setTimeOpen(false)}
              />
            </label>
          ) : (
            <button type="button" className="sp-chip" onClick={() => setTimeOpen(true)}>
              הוסף שעה
            </button>
          )}
          <button
            type="button"
            className="sp-chip"
            aria-expanded={noteOpen}
            aria-controls={noteId}
            onClick={() => setNoteOpen((open) => !open)}
          >
            <NoteIcon size={13} />
            {item.note ? 'הערה' : 'הוסף הערה'}
          </button>
          {schedule.days.length > 1 && (
            <DayMenu
              className="sp-chip"
              ariaLabel={`העבר את ${name} ליום אחר`}
              days={schedule.days}
              counts={props.counts}
              currentDay={item.dayIndex}
              onPick={(dayIndex) => schedule.move(key, dayIndex)}
            >
              העבר ליום...
            </DayMenu>
          )}
        </div>
      )}

      {noteOpen && !missing && (
        <div className="sp-note" id={noteId}>
          <label className="sr-only" htmlFor={`${noteId}-input`}>
            הערה ל{name}
          </label>
          <input
            id={`${noteId}-input`}
            className="field-input sp-note-input"
            type="text"
            dir="auto"
            maxLength={MAX_NOTE_LENGTH}
            placeholder="למשל: להזמין כרטיסים מראש"
            value={item.note ?? ''}
            onChange={(event) => schedule.setNote(key, event.target.value)}
          />
          <span className="sp-note-count" aria-hidden="true">
            {(item.note ?? '').length}/{MAX_NOTE_LENGTH}
          </span>
        </div>
      )}
    </li>
  );
}

/** A custom block's title: a button that turns into an input (Enter saves, Escape cancels). */
function EditableTitle({ title, onSave }: { title: string; onSave: (title: string) => boolean }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function finish(save: boolean) {
    if (save && draft.trim() && draft.trim() !== title && !onSave(draft)) return;
    setEditing(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  }

  if (editing) {
    return (
      <input
        className="field-input sp-title-input"
        type="text"
        dir="auto"
        aria-label="שם הבלוק"
        maxLength={MAX_BLOCK_TITLE_LENGTH}
        value={draft}
        autoFocus
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            finish(true);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            finish(false);
          }
        }}
        onBlur={() => finish(true)}
      />
    );
  }
  return (
    <button
      ref={buttonRef}
      type="button"
      className="sp-block-title sp-block-title-edit"
      dir="auto"
      title="לחצו כדי לשנות את השם"
      aria-label={`${title}, שינוי השם`}
      onClick={() => {
        setDraft(title);
        setEditing(true);
      }}
    >
      {title}
    </button>
  );
}

const FIXED_BLOCKS: BlockType[] = ['AIRPORT_ARRIVAL', 'REST', 'NAP'];

/** Pill buttons under the day's list: add a block to the open day. */
function BlockButtons() {
  const schedule = useSchedule();
  const [customOpen, setCustomOpen] = useState(false);
  const [title, setTitle] = useState('');
  const customButtonRef = useRef<HTMLButtonElement>(null);
  const blocked = schedule.addBlocked;
  const day = schedule.days[schedule.activeDay];

  function closeCustom() {
    setCustomOpen(false);
    setTitle('');
    requestAnimationFrame(() => customButtonRef.current?.focus());
  }

  return (
    <div className="sp-blocks" role="group" aria-label={`הוספת בלוק ל${day?.label ?? 'יום'}`}>
      <div className="sp-blocks-row">
        {FIXED_BLOCKS.map((type) => (
          <button
            key={type}
            type="button"
            className="sp-block-btn"
            disabled={Boolean(blocked)}
            aria-label={`הוסף ${blockLabel(type)} ל${day?.label ?? 'יום'}`}
            onClick={() => schedule.addBlock(type)}
          >
            <BlockIcon type={type} size={14} />
            {blockLabel(type)}
          </button>
        ))}
        <button
          ref={customButtonRef}
          type="button"
          className="sp-block-btn"
          disabled={Boolean(blocked)}
          aria-expanded={customOpen}
          aria-label={`הוסף ${blockLabel('CUSTOM')} ל${day?.label ?? 'יום'}`}
          onClick={() => (customOpen ? closeCustom() : setCustomOpen(true))}
        >
          <BlockIcon type="CUSTOM" size={14} />
          {blockLabel('CUSTOM')}
        </button>
      </div>
      {customOpen && !blocked && (
        <form
          className="sp-custom"
          onSubmit={(event) => {
            event.preventDefault();
            if (!cleanBlockTitle(title)) return;
            if (schedule.addBlock('CUSTOM', title)) closeCustom();
          }}
        >
          <input
            className="field-input sp-custom-input"
            type="text"
            dir="auto"
            aria-label="שם הבלוק החופשי"
            placeholder="למשל: ארוחה משפחתית"
            maxLength={MAX_BLOCK_TITLE_LENGTH}
            required
            value={title}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeCustom();
              }
            }}
          />
          <button
            type="submit"
            className="btn btn-sm btn-secondary"
            disabled={!cleanBlockTitle(title)}
          >
            הוסף
          </button>
        </form>
      )}
      {blocked && <p className="sp-blocks-limit">{schedule.limitText(blocked)}</p>}
    </div>
  );
}

function GripIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="9" cy={y} r="1.6" />
          <circle cx="15" cy={y} r="1.6" />
        </g>
      ))}
    </svg>
  );
}
