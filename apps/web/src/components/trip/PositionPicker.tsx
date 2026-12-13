import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { pickerSlots } from '../../utils/position-picker';
import { dayItems, entryKey, entryName, type ScheduleEntry } from '../../utils/schedule';
import { CheckIcon, CloseIcon, PlusIcon } from '../icons/Icons';
import { useSchedule } from '../schedule/schedule-context';
import { useBackToClose } from './useBackToClose';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  /** The entry to place ("place:<id>" / "block:<itemId>"). */
  entryKeyValue: string;
  /** The day to place it in (its own day, or the one picked in "העבר ליום אחר"). */
  dayIndex: number;
  onClose: () => void;
};

/**
 * "איפה להכניס את X?": the day as a short list with "הכנס כאן" between the stops and
 * "בסוף היום", and a suggested time in an editable field next to "שמור". The time is
 * saved only as the field shows it.
 */
export function PositionPicker({ entryKeyValue: key, dayIndex, onClose }: Props) {
  const schedule = useSchedule();
  const titleId = useId();
  const timeId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  const item = schedule.items.find((entry) => entryKey(entry) === key);
  const place = item?.kind === 'place' ? schedule.places.get(item.placeId) : undefined;
  const missing = item?.kind === 'place' ? schedule.missing.get(item.placeId) : undefined;
  const day = schedule.days[dayIndex];

  // The day without the entry itself: the slots are around the other stops.
  const others = useMemo(
    () => dayItems(schedule.items, dayIndex).filter((entry) => entryKey(entry) !== key),
    [schedule.items, dayIndex, key],
  );
  const slots = useMemo(() => pickerSlots(others), [others]);

  // First: where it is now (same day), else the end of the day.
  const [initial] = useState(() => {
    const current = dayItems(schedule.items, dayIndex).findIndex(
      (entry) => entryKey(entry) === key,
    );
    const index = current >= 0 ? current : others.length;
    const time = current >= 0 ? item?.time : (slots[index]?.suggested ?? item?.time);
    return { index, time: time ?? '' };
  });
  const [slot, setSlot] = useState(initial.index);
  const [time, setTime] = useState(initial.time);
  // Back closes the picker first.
  useBackToClose(true, onClose);

  // The entry left the schedule (removed elsewhere): nothing to place.
  const gone = !item;
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  // Focus the chosen slot on open.
  useEffect(() => {
    sheetRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
  }, []);

  if (!item || !day) return null;
  const name = entryName(item, place, missing);
  const nameOf = (entry: ScheduleEntry) =>
    entry.kind === 'place'
      ? entryName(entry, schedule.places.get(entry.placeId), schedule.missing.get(entry.placeId))
      : entryName(entry, undefined, undefined);

  function choose(index: number) {
    setSlot(index);
    setTime(slots[index]?.suggested ?? item?.time ?? '');
  }

  function save() {
    if (!schedule.move(key, dayIndex, slot)) return;
    if ((item?.time ?? '') !== time) schedule.setTime(key, time || undefined);
    schedule.notify(`${name} נשמר ביום ${dayIndex + 1}${time ? ` ב־${time}` : ''}`);
    onClose();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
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

  return createPortal(
    <div
      className="tl-sheet-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        className="tl-sheet is-bottom pp"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <div className="tl-sheet-head">
          <div>
            <h3 id={titleId} className="tl-sheet-title">
              איפה להכניס את <bdi>{name}</bdi>?
            </h3>
            <p className="pp-day">
              יום {dayIndex + 1} · {day.date}
            </p>
          </div>
          <button type="button" className="sp-icon-btn" aria-label="סגירה" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </div>

        <ol className="pp-list">
          {slots.map((option) => {
            const entry = others[option.index];
            const selected = option.index === slot;
            return (
              <li key={option.index} className="pp-item">
                <button
                  type="button"
                  className={`pp-slot${selected ? ' is-selected' : ''}`}
                  aria-pressed={selected}
                  aria-label={option.atEnd ? 'בסוף היום' : `לפני ${nameOf(entry)}`}
                  onClick={() => choose(option.index)}
                >
                  {selected ? (
                    <>
                      <CheckIcon size={15} />
                      כאן{time && <span dir="ltr"> · {time}</span>}
                    </>
                  ) : (
                    <>
                      <PlusIcon size={15} />
                      {option.atEnd ? 'בסוף היום' : 'הכנס כאן'}
                    </>
                  )}
                </button>
                {entry && (
                  <p className="pp-entry">
                    <span className="pp-time" dir="ltr">
                      {entry.time ?? ''}
                    </span>
                    <bdi className="pp-name">{nameOf(entry)}</bdi>
                  </p>
                )}
              </li>
            );
          })}
        </ol>

        <div className="pp-footer">
          <label className="pp-time-field" htmlFor={timeId}>
            <span>שעה מוצעת</span>
            <input
              id={timeId}
              className="field-input"
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          <button type="button" className="btn btn-primary pp-save" onClick={save}>
            שמור
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
