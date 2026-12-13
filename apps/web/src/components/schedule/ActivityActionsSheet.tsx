import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Place } from '../../api/trips';
import { MAX_BLOCK_TITLE_LENGTH } from '../../utils/blocks';
import { dayCounts, dayItems, entryKey, entryName, MAX_NOTE_LENGTH } from '../../utils/schedule';
import { REMOVE_CONFIRM_MS, REMOVE_CONFIRM_TEXTS } from '../../utils/schedule-button';
import { isLatLng } from '../../utils/day-map';
import {
  CalendarIcon,
  CloseIcon,
  InfoIcon,
  MapPinIcon,
  NavigateIcon,
  ReorderIcon,
  TrashIcon,
} from '../icons/Icons';
import { DayMenu } from './DayMenu';
import { dispatchRemoveConfirm, useRemoveConfirm } from './remove-confirm-store';
import { useSchedule } from './schedule-context';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Directions to a place by its position, in Google Maps (a new tab; no API call). */
function navigateUrl(point: { lat: number; lng: number }): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}`;
}

type Props = {
  /** The entry's key ("place:<id>" / "block:<itemId>"). */
  entryKeyValue: string;
  /** The entry's button: the popover sits next to it, and focus goes back to it. */
  trigger: HTMLButtonElement;
  /** A bottom sheet (phone drawer) instead of a popover. */
  narrow: boolean;
  onClose: () => void;
  onDetails: (place: Place) => void;
  onShowOnMap: (key: string) => void;
  /**
   * The phone: "שנה מיקום ביום", and "העבר ליום אחר" then asks where in that day (the
   * position picker). Without it the entry moves to the end of the picked day.
   */
  onReposition?: (key: string, dayIndex: number) => void;
};

/**
 * What can be done with one timeline entry: time, note, the custom block's name, another
 * day, the place's details, the map, and removing it (after "להסיר מהלוז?"). Focus stays
 * inside; Escape or a click outside closes it.
 */
export function ActivityActionsSheet({
  entryKeyValue: key,
  trigger,
  narrow,
  onClose,
  onDetails,
  onShowOnMap,
  onReposition,
}: Props) {
  const schedule = useSchedule();
  const titleId = useId();
  const noteId = useId();
  const timeId = useId();
  const owner = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const confirm = useRemoveConfirm();
  const confirming = confirm?.owner === owner;

  const item = schedule.items.find((entry) => entryKey(entry) === key);
  const place = item?.kind === 'place' ? schedule.places.get(item.placeId) : undefined;
  const missing = item?.kind === 'place' ? schedule.missing.get(item.placeId) : undefined;
  const [title, setTitle] = useState(item?.kind === 'block' ? (item.title ?? '') : '');

  // The entry left the schedule (removed here or elsewhere): nothing to act on.
  const gone = !item;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  // A popover next to the entry on wide screens (kept inside the viewport).
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (narrow || !sheet) return;
    const position = () => {
      const rect = trigger.getBoundingClientRect();
      const margin = 8;
      const height = sheet.offsetHeight;
      const width = sheet.offsetWidth;
      const below = rect.bottom + 4 + height <= window.innerHeight - margin;
      const top = below
        ? rect.bottom + 4
        : Math.max(margin, Math.min(rect.top - 4 - height, window.innerHeight - height - margin));
      // RTL: line up the right edges.
      const left = Math.min(
        Math.max(margin, rect.right - width),
        window.innerWidth - width - margin,
      );
      sheet.style.top = `${top}px`;
      sheet.style.left = `${left}px`;
    };
    position();
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
    };
  }, [narrow, trigger, confirming]);

  // Focus in on open.
  useEffect(() => {
    sheetRef.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, []);

  // A click outside closes it (the day menu, in its own layer, is not outside).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (sheetRef.current?.contains(target) || target.closest?.('.day-menu')) return;
      if (trigger.contains(target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [onClose, trigger]);

  // The remove question closes by itself after 5 seconds, and with the sheet.
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(
      () => dispatchRemoveConfirm({ type: 'tick', now: Date.now() }),
      REMOVE_CONFIRM_MS,
    );
    return () => window.clearTimeout(timer);
  }, [confirming]);
  useEffect(
    () => () => void dispatchRemoveConfirm({ type: 'cancel', owner, reason: 'blur' }),
    [owner],
  );
  // When the question closes (no, timeout), focus goes back to "הסר מהלוז".
  const wasConfirming = useRef(false);
  useEffect(() => {
    if (wasConfirming.current && !confirming) {
      const active = document.activeElement;
      if (!active || !sheetRef.current?.contains(active) || active === document.body) {
        removeRef.current?.focus();
      }
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  if (!item) return null;
  const name = entryName(item, place, missing);
  const dayList = dayItems(schedule.items, item.dayIndex);

  function confirmRemove() {
    const result = dispatchRemoveConfirm({ type: 'confirm', owner });
    if (result.remove) {
      schedule.remove(result.remove);
      onClose();
    }
  }

  function cancelRemove() {
    dispatchRemoveConfirm({ type: 'cancel', owner, reason: 'button' });
  }

  function saveTitle() {
    if (item?.kind !== 'block' || item.blockType !== 'CUSTOM') return;
    const current = item.title ?? '';
    if (!title.trim() || title.trim() === current) {
      setTitle(current);
      return;
    }
    if (!schedule.setTitle(key, title)) setTitle(current);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (confirming) cancelRemove();
      else onClose();
      return;
    }
    if (event.key !== 'Tab' || !sheetRef.current) return;
    const focusables = Array.from(sheetRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const sheet = (
    <div
      ref={sheetRef}
      className={`tl-sheet ${narrow ? 'is-bottom' : 'is-popover'}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      dir="rtl"
      onKeyDown={handleKeyDown}
    >
      <div className="tl-sheet-head">
        <h3 id={titleId} className="tl-sheet-title">
          <bdi>{name}</bdi>
        </h3>
        <button type="button" className="sp-icon-btn" aria-label="סגירה" onClick={onClose}>
          <CloseIcon size={16} />
        </button>
      </div>

      {/* A place that is gone (or could not load) offers only removing it. */}
      {!missing && (
        <div className="tl-sheet-fields">
          <div className="tl-sheet-field">
            <label htmlFor={timeId}>שעה</label>
            <input
              id={timeId}
              className="field-input tl-sheet-time"
              type="time"
              value={item.time ?? ''}
              onChange={(event) => schedule.setTime(key, event.target.value || undefined)}
            />
            {item.time && (
              <button
                type="button"
                className="tl-sheet-link"
                onClick={() => schedule.setTime(key, undefined)}
              >
                בלי שעה
              </button>
            )}
          </div>

          {item.kind === 'block' && item.blockType === 'CUSTOM' && (
            <div className="tl-sheet-field">
              <label htmlFor={`${titleId}-name`}>שם</label>
              <input
                id={`${titleId}-name`}
                className="field-input"
                type="text"
                dir="auto"
                maxLength={MAX_BLOCK_TITLE_LENGTH}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onBlur={saveTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    saveTitle();
                  }
                }}
              />
            </div>
          )}

          <div className="tl-sheet-field">
            <label htmlFor={noteId}>הערה</label>
            <input
              id={noteId}
              className="field-input"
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
        </div>
      )}

      <div className="tl-sheet-actions">
        {!missing && schedule.days.length > 1 && (
          <DayMenu
            className="tl-sheet-action"
            ariaLabel={`העבר את ${name} ליום אחר`}
            days={schedule.days}
            counts={dayCounts(schedule.items, schedule.days.length)}
            currentDay={item.dayIndex}
            onPick={(dayIndex) => {
              if (onReposition) {
                onReposition(key, dayIndex);
                return;
              }
              if (schedule.move(key, dayIndex)) {
                schedule.notify(`${name} הועבר ל${schedule.days[dayIndex]?.label ?? 'יום אחר'}`);
              }
              onClose();
            }}
          >
            <CalendarIcon size={16} />
            העבר ליום אחר
          </DayMenu>
        )}
        {onReposition && dayList.length > 1 && (
          <button
            type="button"
            className="tl-sheet-action"
            onClick={() => onReposition(key, item.dayIndex)}
          >
            <ReorderIcon size={16} />
            שנה מיקום ביום
            <span className="tl-sheet-meta">
              תחנה {dayList.findIndex((entry) => entryKey(entry) === key) + 1} מתוך {dayList.length}
            </span>
          </button>
        )}
        {place && (
          <button type="button" className="tl-sheet-action" onClick={() => onDetails(place)}>
            <InfoIcon size={16} />
            פרטי המקום
          </button>
        )}
        {place && (
          <button type="button" className="tl-sheet-action" onClick={() => onShowOnMap(key)}>
            <MapPinIcon size={16} />
            הצג במפה
          </button>
        )}
        {narrow && place && isLatLng(place) && (
          <a
            className="tl-sheet-action"
            href={navigateUrl(place)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <NavigateIcon size={16} />
            נווט עם Google Maps
            <span className="sr-only"> (נפתח בחלון חדש)</span>
          </a>
        )}

        {confirming ? (
          <div className="tl-sheet-confirm" role="group" aria-label={REMOVE_CONFIRM_TEXTS.question}>
            <span>{REMOVE_CONFIRM_TEXTS.question}</span>
            <button
              type="button"
              className="bank-chip bank-chip-solid"
              autoFocus
              aria-label={`${REMOVE_CONFIRM_TEXTS.yes}: ${name}`}
              onClick={confirmRemove}
            >
              {REMOVE_CONFIRM_TEXTS.yes}
            </button>
            <button type="button" className="bank-chip" onClick={cancelRemove}>
              {REMOVE_CONFIRM_TEXTS.no}
            </button>
          </div>
        ) : (
          <button
            ref={removeRef}
            type="button"
            className="tl-sheet-action tl-sheet-remove"
            onClick={() =>
              dispatchRemoveConfirm({ type: 'open', owner, placeId: key, now: Date.now() })
            }
          >
            <TrashIcon size={16} />
            הסר מהלוז
          </button>
        )}
      </div>
    </div>
  );

  return createPortal(
    narrow ? <div className="tl-sheet-backdrop">{sheet}</div> : sheet,
    document.body,
  );
}
