import { useEffect, useId, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import type { Place } from '../../api/trips';
import { dayCounts, placeKey } from '../../utils/schedule';
import {
  REMOVE_CONFIRM_MS,
  REMOVE_CONFIRM_TEXTS,
  SCHEDULE_BUTTON_TEXTS,
  scheduleButtonState,
  type CancelReason,
  type RemoveConfirmEvent,
} from '../../utils/schedule-button';
import { useTripSheets } from '../trip/trip-sheets';
import { CheckIcon, PlusIcon } from '../icons/Icons';
import { DayMenu } from './DayMenu';
import { dispatchRemoveConfirm, useRemoveConfirm } from './remove-confirm-store';
import { useSchedule } from './schedule-context';

/**
 * A green "הוסף ליום" (pick a day), or a black "הסר מהלוז" when the place is already in
 * the schedule. "הסר מהלוז" first asks "להסיר מהלוז?" inline; only "כן, הסר" removes, through
 * the schedule's normal save (autosave, version check).
 */
export function ScheduleButton({
  place,
  className = '',
  compact = false,
}: {
  place: Place;
  className?: string;
  /** A round icon button: "+" to add, a check once scheduled (the bank's cards). */
  compact?: boolean;
}) {
  const schedule = useSchedule();
  // The phone's "גלה": "+" adds to the selected day at once; a check opens the stop's actions.
  const sheets = useTripSheets();
  const owner = useId();
  const buttonId = useId();
  const questionId = useId();
  const confirm = useRemoveConfirm();
  const groupRef = useRef<HTMLDivElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  /** Focus the button (by id) after the next render: cancel, or after removing. */
  const focusButtonRef = useRef(false);

  const state = scheduleButtonState(
    schedule.dayOf(place.id),
    schedule.status,
    schedule.days.length,
  );
  const confirming = state.kind === 'remove' && confirm?.owner === owner;

  /** Runs one confirmation step and acts on its result. */
  function step(event: RemoveConfirmEvent) {
    // Was focus inside the question? (A timeout moves it back only then.)
    const hadFocus = groupRef.current?.contains(document.activeElement) ?? false;
    const result = dispatchRemoveConfirm(event);
    if (result.remove) {
      focusButtonRef.current = true;
      schedule.remove(placeKey(result.remove));
    } else if (result.restoreFocus && (!result.timedOut || hadFocus)) {
      focusButtonRef.current = true;
    }
  }

  const cancel = (reason: CancelReason) => step({ type: 'cancel', owner, reason });

  // Every render: return focus to the button once it is back (it is a new element).
  useEffect(() => {
    if (!focusButtonRef.current || confirming) return;
    focusButtonRef.current = false;
    document.getElementById(buttonId)?.focus();
  });

  // While asking: focus "כן, הסר", close after 5 seconds or on a click elsewhere.
  useEffect(() => {
    if (!confirming) return;
    yesRef.current?.focus();
    const timer = window.setTimeout(
      () => step({ type: 'tick', now: Date.now() }),
      REMOVE_CONFIRM_MS,
    );
    const onPointerDown = (event: PointerEvent) => {
      if (!groupRef.current?.contains(event.target as Node)) cancel('outside');
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('pointerdown', onPointerDown);
    };
    // Only when the question opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirming]);

  // The place left the schedule another way (the panel, another device): drop the question.
  const staleQuestion = state.kind !== 'remove' && confirm?.owner === owner;
  useEffect(() => {
    if (staleQuestion) dispatchRemoveConfirm({ type: 'cancel', owner, reason: 'blur' });
  }, [staleQuestion, owner]);

  // A button that goes away (dialog closed, place removed elsewhere) drops its question.
  useEffect(
    () => () => void dispatchRemoveConfirm({ type: 'cancel', owner, reason: 'blur' }),
    [owner],
  );

  if (sheets && compact) {
    if (state.kind === 'remove') {
      return (
        <button
          id={buttonId}
          type="button"
          className={`sp-add-icon is-added ${className}`}
          aria-haspopup="dialog"
          aria-label={`${place.name} בלוז, יום ${state.dayIndex + 1}. פעולות`}
          onClick={(event) => sheets.openActions(placeKey(place.id), event.currentTarget)}
        >
          <CheckIcon size={18} />
        </button>
      );
    }
    const day = schedule.activeDay;
    return (
      <button
        id={buttonId}
        type="button"
        className={`sp-add-icon ${className}`}
        disabled={state.kind === 'add-menu' && state.disabled}
        aria-label={`הוסף את ${place.name} ליום ${day + 1}`}
        onClick={() => {
          if (!schedule.add(place, day, undefined, { quiet: true })) return;
          schedule.notify(`${place.name} נוסף ליום ${day + 1}`, [
            { label: 'שנה מיקום', onClick: () => sheets.openPicker(placeKey(place.id)) },
            { label: 'בטל', onClick: () => schedule.remove(placeKey(place.id)) },
          ]);
        }}
      >
        <PlusIcon size={18} />
      </button>
    );
  }

  if (state.kind === 'remove' && confirming) {
    return (
      <div
        ref={groupRef}
        className={`bank-remove-confirm sp-remove-confirm ${className}`}
        role="group"
        aria-labelledby={questionId}
        onPointerDown={(event) => event.stopPropagation()} // no card drag from here
        onMouseDown={(event) => event.preventDefault()} // keep focus (Safari) while clicking
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key !== 'Escape') return;
          // The details window must not close on this Escape.
          event.stopPropagation();
          event.preventDefault();
          cancel('escape');
        }}
        onBlur={(event: FocusEvent) => {
          const next = event.relatedTarget as Node | null;
          if (next && groupRef.current?.contains(next)) return;
          // Leaving the window (another app, another tab) is not leaving the card.
          if (!next && !document.hasFocus()) return;
          cancel('blur');
        }}
      >
        {/* Focus lands on "כן, הסר" inside this labelled group, so the question is read first. */}
        <span id={questionId}>{REMOVE_CONFIRM_TEXTS.question}</span>
        <button
          ref={yesRef}
          type="button"
          className="bank-chip bank-chip-solid"
          aria-label={`${REMOVE_CONFIRM_TEXTS.yes}: ${place.name}`}
          onClick={() => step({ type: 'confirm', owner })}
        >
          {REMOVE_CONFIRM_TEXTS.yes}
        </button>
        <button type="button" className="bank-chip" onClick={() => cancel('button')}>
          {REMOVE_CONFIRM_TEXTS.no}
        </button>
      </div>
    );
  }

  if (state.kind === 'remove') {
    return (
      <button
        id={buttonId}
        type="button"
        className={
          compact
            ? `sp-add-icon is-added ${className}`
            : `btn btn-sm sp-add sp-add-remove ${className}`
        }
        aria-label={SCHEDULE_BUTTON_TEXTS.removeLabel(place.name, state.dayIndex)}
        title={compact ? SCHEDULE_BUTTON_TEXTS.remove : undefined}
        onClick={() => step({ type: 'open', owner, placeId: place.id, now: Date.now() })}
      >
        {compact ? <CheckIcon size={18} /> : SCHEDULE_BUTTON_TEXTS.remove}
      </button>
    );
  }

  if (state.kind === 'add-direct') {
    return (
      <button
        id={buttonId}
        type="button"
        className={
          compact ? `sp-add-icon ${className}` : `btn btn-sm sp-add sp-add-go ${className}`
        }
        aria-label={SCHEDULE_BUTTON_TEXTS.addLabel(place.name)}
        title={compact ? SCHEDULE_BUTTON_TEXTS.add : undefined}
        onClick={() => schedule.add(place, 0)}
      >
        <PlusIcon size={compact ? 18 : 14} />
        {!compact && SCHEDULE_BUTTON_TEXTS.add}
      </button>
    );
  }

  return (
    <DayMenu
      id={buttonId}
      className={compact ? `sp-add-icon ${className}` : `btn btn-sm sp-add sp-add-go ${className}`}
      ariaLabel={SCHEDULE_BUTTON_TEXTS.addMenuLabel(place.name)}
      days={schedule.days}
      counts={dayCounts(schedule.items, schedule.days.length)}
      disabled={state.disabled}
      // The day open in the schedule comes first ("הוסף תחנה ליום" leads here).
      focusDay={schedule.activeDay}
      onPick={(dayIndex) => schedule.add(place, dayIndex)}
    >
      <PlusIcon size={compact ? 18 : 14} />
      {!compact && SCHEDULE_BUTTON_TEXTS.add}
    </DayMenu>
  );
}

/** "בלוז · יום N" on a scheduled place's card. */
export function ScheduledBadge({ placeId }: { placeId: string }) {
  const day = useSchedule().dayOf(placeId);
  if (day === undefined) return null;
  return <span className="sp-badge">בלוז · יום {day + 1}</span>;
}
