import { type KeyboardEvent, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { BUILD_BAR_MS, BUILD_TEXTS, buildButtonLabel } from '../../utils/build-schedule';
import { CloseIcon, SparklesIcon } from '../icons/Icons';
import { useSchedule } from './schedule-context';
import '../PlaceDetailsDialog.css';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * "בנה לי לוז" at the top of the schedule panel: asks first when the schedule has items,
 * builds on the server (nothing saved there), applies the result through the normal save,
 * then offers "בטל" and "הגרל שוב" in a bar for 15 seconds or until the next edit.
 * On the phone the button is shown only on an empty day (showButton); the bar, the
 * messages and the question stay. The state and the steps live in ScheduleProvider (they go on while the panel is closed);
 * this shows them. The bar's 15 seconds count only while it is on screen.
 */
export function BuildSchedule({
  showButton = true,
  secondary = false,
}: {
  showButton?: boolean;
  /** A quieter "בנה לוז לכל הטיול" (the phone's empty day in a trip that has stops). */
  secondary?: boolean;
}) {
  const schedule = useSchedule();
  const { build: state, buildDispatch: dispatch, buildButtonRef, registerBuildView } = schedule;
  const barRef = useRef<HTMLDivElement>(null);

  // The provider shows the automatic build's line as a toast while this is not on screen.
  useEffect(() => registerBuildView(), [registerBuildView]);

  // The bar closes after 15 seconds; not while the user is in it (keyboard or mouse).
  const barOpen = state.bar !== null;
  useEffect(() => {
    if (!barOpen) return;
    let timer = 0;
    const tick = () => {
      const bar = barRef.current;
      if (bar && (bar.contains(document.activeElement) || bar.matches(':hover'))) {
        timer = window.setTimeout(tick, 2000);
        return;
      }
      dispatch({ type: 'HIDE_BAR' });
    };
    timer = window.setTimeout(tick, BUILD_BAR_MS);
    return () => window.clearTimeout(timer);
  }, [barOpen, state.bar?.seed, dispatch]);

  const busy = state.phase === 'building' || state.phase === 'undoing';
  const ready = schedule.status === 'ready' && schedule.days.length > 0;

  return (
    <div className={`sp-build${showButton ? '' : ' is-quiet'}`}>
      {showButton && (
        <button
          ref={buildButtonRef}
          type="button"
          className={`btn ${secondary ? 'btn-secondary' : 'btn-primary'} sp-build-btn`}
          disabled={!ready || busy}
          aria-busy={state.phase === 'building'}
          onClick={() => dispatch({ type: 'CLICK', hasItems: schedule.items.length > 0 })}
        >
          {state.phase === 'building' ? (
            <span className="sp-build-spinner" aria-hidden="true" />
          ) : (
            <SparklesIcon size={17} />
          )}
          {secondary && state.phase !== 'building' ? 'בנה לוז לכל הטיול' : buildButtonLabel(state)}
        </button>
      )}

      {state.bar && (
        <div ref={barRef} className="sp-build-bar" role="group" aria-label={BUILD_TEXTS.built}>
          <span className="sp-build-bar-text">{BUILD_TEXTS.built}</span>
          <button
            type="button"
            className="bank-chip"
            disabled={busy}
            onClick={() => dispatch({ type: 'UNDO' })}
          >
            {state.phase === 'undoing' ? BUILD_TEXTS.undoing : BUILD_TEXTS.undo}
          </button>
          <button
            type="button"
            className="bank-chip bank-chip-solid"
            disabled={busy}
            onClick={() => dispatch({ type: 'CLICK', hasItems: true })}
          >
            {BUILD_TEXTS.reroll}
          </button>
          <button
            type="button"
            className="sp-icon-btn sp-build-bar-close"
            aria-label={BUILD_TEXTS.closeBar}
            onClick={() => dispatch({ type: 'HIDE_BAR' })}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}

      {state.message && (
        <p
          className={`sp-build-message${state.message.kind === 'error' ? ' is-error' : ''}`}
          role={state.message.kind === 'error' ? 'alert' : undefined}
        >
          <span>{state.message.text}</span>
          <button
            type="button"
            className="sp-icon-btn sp-build-bar-close"
            aria-label="סגירת ההודעה"
            onClick={() => dispatch({ type: 'DISMISS_MESSAGE' })}
          >
            <CloseIcon size={14} />
          </button>
        </p>
      )}

      {state.phase === 'confirming' && (
        <ConfirmDialog
          onConfirm={() => dispatch({ type: 'CONFIRM' })}
          onCancel={() => {
            dispatch({ type: 'CANCEL' });
            buildButtonRef.current?.focus();
          }}
        />
      )}
    </div>
  );
}

/** "זה יחליף את הלוז הקיים. להמשיך?" as a small modal; focus starts on "ביטול". */
function ConfirmDialog({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) {
  const titleId = useId();
  const textId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Keys stay in this dialog (the schedule drawer behind it has its own handlers).
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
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
      className="pd-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={panelRef}
        className="pd-panel sp-build-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <div className="sp-build-dialog-content">
          <h2 id={titleId} className="sp-build-dialog-title">
            {BUILD_TEXTS.confirmTitle}
          </h2>
          <p id={textId} className="sp-build-dialog-text">
            {BUILD_TEXTS.confirmText}
          </p>
          <div className="sp-build-dialog-actions">
            <button type="button" className="btn btn-primary" onClick={onConfirm}>
              {BUILD_TEXTS.confirmYes}
            </button>
            <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel}>
              {BUILD_TEXTS.confirmNo}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
