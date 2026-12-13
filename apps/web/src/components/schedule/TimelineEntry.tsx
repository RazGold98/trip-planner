import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { knownPlacePeriods, subscribeKnownPeriods } from '../../api/place-details';
import type { Place } from '../../api/trips';
import { interestLabel, restaurantSubcategoryLabel } from '../../i18n/trip-labels';
import { categoryGroup, type DayPhase, PHASE_LABELS } from '../../utils/day-summary';
import { formatDistance } from '../../utils/format';
import { isClosedAtItem } from '../../utils/opening-hours';
import { entryKey, entryName, MISSING_PLACE_TEXTS, type ScheduleEntry } from '../../utils/schedule';
import { useDayMapFocus } from '../daymap/day-map-store';
import {
  CoffeeIcon,
  GripIcon,
  LandmarkIcon,
  MapPinIcon,
  MoonIcon,
  MountainIcon,
  TagIcon,
  UtensilsIcon,
} from '../icons/Icons';
import { BlockIcon } from './BlockIcon';
import { type DragData, type DropData, useSchedule } from './schedule-context';

/**
 * Where an entry stands during the trip. Only 'planned' is used now; the others are for
 * a later live mode (done, current and next stop).
 */
export type EntryStatus = 'planned' | 'done' | 'current' | 'next';

type Props = {
  item: ScheduleEntry;
  /** 1-based, for the drag handle's name. */
  position: number;
  tripId: string;
  /** Drag handles are shown (the "עריכה" toggle). */
  editing: boolean;
  /** A phase label ("בוקר", "ערב"...) starts at this entry. */
  phase?: DayPhase;
  status?: EntryStatus;
  /** Opens the entry's actions (the button is where focus returns). */
  onOpen: (key: string, trigger: HTMLButtonElement) => void;
};

/** "איטלקי · 833 מ' מהמלון": what the place is and how far from the hotel (straight line). */
function placeContext(place: Place): string {
  const what =
    place.category === 'restaurants' && place.subcategory
      ? restaurantSubcategoryLabel(place.subcategory)
      : interestLabel(place.category);
  if (place.nameUnavailable) return what;
  return `${what} · ${formatDistance(place.distanceMeters)} מהמלון`;
}

/** The thumbnail: the category's line icon on a tinted square (no photo request). */
function CategoryIcon({ category }: { category: string }) {
  const size = 22;
  if (category === 'coffee_and_cafes') return <CoffeeIcon size={size} />;
  switch (categoryGroup(category)) {
    case 'sights':
      return <LandmarkIcon size={size} />;
    case 'outdoors':
      return <MountainIcon size={size} />;
    case 'food':
      return <UtensilsIcon size={size} />;
    case 'nightlife':
      return <MoonIcon size={size} />;
    default:
      return <TagIcon size={size} />;
  }
}

/** One stop on the day's timeline: time, a marker on the rail, and the stop itself. */
export function TimelineEntry({
  item,
  position,
  tripId,
  editing,
  phase,
  status = 'planned',
  onOpen,
}: Props) {
  const schedule = useSchedule();
  const key = entryKey(item);
  // Hours only from place windows already opened in this visit (never a new request).
  const periods = useSyncExternalStore(subscribeKnownPeriods, () =>
    item.kind === 'place' ? knownPlacePeriods(tripId, item.placeId) : undefined,
  );
  const closedThen = isClosedAtItem(periods, schedule.days[item.dayIndex]?.iso, item.time);
  const place = item.kind === 'place' ? schedule.places.get(item.placeId) : undefined;
  const missing = item.kind === 'place' ? schedule.missing.get(item.placeId) : undefined;
  const name = entryName(item, place, missing);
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
  } = useSortable({
    id: `item:${key}`,
    data: { ...data } as DragData & DropData,
    // Outside edit mode an entry is not dragged, but bank cards still drop onto it.
    disabled: { draggable: !editing, droppable: false },
  });
  // A card dragged from the bank onto this entry goes in before it.
  const showDropLine = isOver && schedule.dragging?.kind === 'bank';
  // Picked on the day map: highlighted and brought into view.
  const mapFocus = useDayMapFocus();
  const mapPicked = mapFocus?.from === 'map' && mapFocus.key === key;
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (mapPicked) rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mapPicked, mapFocus?.seq]);

  const variant =
    item.kind === 'place'
      ? 'is-place'
      : item.blockType === 'AIRPORT_ARRIVAL'
        ? 'is-logistics'
        : 'is-free';
  const group = place ? categoryGroup(place.category) : 'none';

  return (
    <li
      ref={(element) => {
        setNodeRef(element);
        rowRef.current = element;
      }}
      className={`tl-entry ${variant}${isDragging ? ' is-dragging' : ''}${showDropLine ? ' is-drop-target' : ''}${mapPicked ? ' is-map-picked' : ''}`}
      data-status={status}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {phase && (
        <p className="tl-phase">
          <span>{PHASE_LABELS[phase]}</span>
        </p>
      )}
      <div className="tl-row">
        <span className="tl-time" dir="ltr">
          {item.time ?? ''}
        </span>
        <span className="tl-rail" aria-hidden="true">
          <span className={`tl-marker tl-marker-${group}`} />
        </span>

        <button
          type="button"
          className="tl-main"
          aria-haspopup="dialog"
          aria-label={`${name}${item.time ? `, ${item.time}` : ''}. פעולות`}
          onClick={(event) => onOpen(key, event.currentTarget)}
        >
          {item.kind === 'block' ? (
            <>
              <span className="tl-block-icon">
                <BlockIcon type={item.blockType} size={16} />
              </span>
              <span className="tl-text">
                <span className="tl-name tl-block-name" dir="auto">
                  {name}
                </span>
                {item.note && (
                  <span className="tl-note" dir="auto">
                    {item.note}
                  </span>
                )}
              </span>
            </>
          ) : place ? (
            <>
              <span className="tl-thumb">
                <CategoryIcon category={place.category} />
              </span>
              <span className="tl-text">
                <span className="tl-name-line">
                  <bdi className="tl-name">{place.name}</bdi>
                  {closedThen && (
                    <span className="sp-closed" title="סגור בשעה הזו">
                      !<span className="sr-only">סגור בשעה הזו</span>
                    </span>
                  )}
                </span>
                <span className="tl-meta">{placeContext(place)}</span>
                {item.note && (
                  <span className="tl-note" dir="auto">
                    {item.note}
                  </span>
                )}
              </span>
            </>
          ) : missing ? (
            <>
              <span className="tl-thumb">
                <MapPinIcon size={22} />
              </span>
              <span className="tl-text">
                <span className="tl-name sp-missing">{MISSING_PLACE_TEXTS[missing]}</span>
              </span>
            </>
          ) : (
            <>
              <span className="tl-thumb skeleton" />
              <span className="tl-text sp-resolving">
                <span className="sr-only">טוען את פרטי המקום…</span>
                <span className="skeleton skeleton-line" />
              </span>
            </>
          )}
        </button>

        {editing && (
          <button
            ref={setActivatorNodeRef}
            type="button"
            className="sp-handle"
            {...attributes}
            {...listeners}
            aria-label={`גרירה: ${name} (מקום ${position})`}
          >
            <GripIcon />
          </button>
        )}
      </div>
    </li>
  );
}
