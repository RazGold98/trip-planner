import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { type TouchEventHandler, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { knownPlacePeriods, subscribeKnownPeriods } from '../../api/place-details';
import type { Place } from '../../api/trips';
import { placeKindLabel } from '../../i18n/trip-labels';
import { categoryGroup, type DayPhase, PHASE_LABELS } from '../../utils/day-summary';
import { formatDistance } from '../../utils/format';
import { isClosedAtItem } from '../../utils/opening-hours';
import { entryKey, entryName, MISSING_PLACE_TEXTS, type ScheduleEntry } from '../../utils/schedule';
import { useDayMapFocus } from '../daymap/day-map-store';
import { CategoryIcon } from '../CategoryIcon';
import { GripIcon, MapPinIcon } from '../icons/Icons';
import { BlockIcon } from './BlockIcon';
import { PlaceThumb } from './PlaceThumb';
import { usePlaceThumbnail } from './usePlaceThumbnail';
import { thumbnailCredit } from '../../utils/place-thumbnails';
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
  /** The stop's number on the day map (located places only). */
  number?: number;
  /** The phone: a long press (about 400ms) on the entry starts dragging it. */
  longPress?: boolean;
  /** Opens the entry's actions (the button is where focus returns). */
  onOpen: (key: string, trigger: HTMLButtonElement) => void;
};

/**
 * "מסעדה איטלקית · 833 מ' מהמלון": what the place is and how far from the hotel (straight
 * line). Each part stays on one line with the dot at the end of the first, so a wrapped
 * line never starts with "·".
 */
function PlaceContext({ place }: { place: Place }) {
  const kind = placeKindLabel(place.category, place.subcategory);
  if (place.nameUnavailable) return <span className="tl-nowrap">{kind}</span>;
  return (
    <>
      <span className="tl-nowrap">{kind} ·</span>{' '}
      <span className="tl-nowrap">{formatDistance(place.distanceMeters)} מהמלון</span>
    </>
  );
}

/** One stop on the day's timeline: time, a marker on the rail, and the stop itself. */
export function TimelineEntry({
  item,
  position,
  tripId,
  editing,
  phase,
  status = 'planned',
  number,
  longPress = false,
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
    disabled: { draggable: !editing && !longPress, droppable: false },
  });
  // A long-press drag that ends where it started must not also open the actions.
  const draggedAt = useRef(0);
  useEffect(() => {
    if (!isDragging) return;
    return () => {
      draggedAt.current = Date.now();
    };
  }, [isDragging]);
  // A card dragged from the bank onto this entry goes in before it.
  const showDropLine = isOver && schedule.dragging?.kind === 'bank';
  // Picked on the day map: highlighted and brought into view.
  const mapFocus = useDayMapFocus();
  const mapPicked = mapFocus?.from === 'map' && mapFocus.key === key;
  const rowRef = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    if (mapPicked) rowRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [mapPicked, mapFocus?.seq]);
  // A photo only for a place with its details (not a custom place whose name is gone).
  const thumbnail = usePlaceThumbnail(
    tripId,
    place && !place.nameUnavailable ? place.id : undefined,
    rowRef,
  );
  // The photo's credit is shown while the photo is (Google's and the licenses' rule).
  const [shownPhoto, setShownPhoto] = useState<string>();
  const credit = thumbnail && shownPhoto === thumbnail.url ? thumbnailCredit(thumbnail) : null;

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
          <span
            className={`tl-marker tl-marker-${item.kind === 'block' ? 'block' : group}${number ? ' has-number' : ''}`}
          >
            {number}
          </span>
        </span>

        <button
          type="button"
          className="tl-main"
          aria-haspopup="dialog"
          aria-label={`${name}${item.time ? `, ${item.time}` : ''}. פעולות`}
          onClick={(event) => {
            if (Date.now() - draggedAt.current < 500) return;
            onOpen(key, event.currentTarget);
          }}
          // Touch only: a mouse still drags with the handle in edit mode.
          onTouchStart={
            longPress && !editing
              ? (listeners?.onTouchStart as TouchEventHandler<HTMLButtonElement> | undefined)
              : undefined
          }
        >
          {item.kind === 'block' ? (
            <>
              <span className="tl-thumb tl-block-thumb">
                <span className="tl-block-icon">
                  <BlockIcon type={item.blockType} size={20} />
                </span>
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
              <PlaceThumb
                category={place.category}
                thumbnail={thumbnail}
                onLoaded={setShownPhoto}
              />
              <span className="tl-text">
                <span className="tl-name-line">
                  <bdi className="tl-name">{place.name}</bdi>
                  {closedThen && (
                    <span className="sp-closed" title="סגור בשעה הזו">
                      !<span className="sr-only">סגור בשעה הזו</span>
                    </span>
                  )}
                </span>
                <span className="tl-meta">
                  <CategoryIcon category={place.category} size={14} />
                  <span className="tl-meta-text">
                    <PlaceContext place={place} />
                  </span>
                </span>
                {item.note && (
                  <span className="tl-note" dir="auto">
                    {item.note}
                  </span>
                )}
                {credit?.author && (
                  // Plain text: the row is a button, so the license cannot be a link here.
                  <span className={`tl-credit${credit.license ? ' has-license' : ''}`}>
                    {credit.license ? (
                      // Wraps only between the parts: the license always stays visible.
                      <>
                        <span className="tl-nowrap">
                          צילום: <bdi>{credit.author}</bdi> ·
                        </span>{' '}
                        <bdi className="tl-nowrap">{credit.license}</bdi>
                      </>
                    ) : (
                      <>
                        צילום: <bdi>{credit.author}</bdi>
                      </>
                    )}
                  </span>
                )}
              </span>
            </>
          ) : missing ? (
            <>
              <span className="tl-thumb">
                <MapPinIcon size={24} />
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
