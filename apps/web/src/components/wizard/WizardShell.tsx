import { type FormEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import { WIZARD_STEP_COUNT, WIZARD_TEXTS } from '../../utils/trip-wizard';
import { ChevronRightIcon } from '../icons/Icons';
import './WizardShell.css';

type Props = {
  step: number;
  question: string;
  /** Regular-weight text under the question. */
  hint?: string;
  /** A small line above the question (the destination photo from step 2 on). */
  context?: ReactNode;
  onBack: () => void;
  /** "חזרה", or "ביטול" on the first step (it leaves the wizard). */
  backLabel: string;
  /** The main button; without it the bottom bar shows only "דלג" (if given). */
  next?: { label: string; onClick: () => void; busy?: boolean; disabled?: boolean };
  /** A quiet "דלג" for optional steps. */
  onSkip?: () => void;
  /** A message right above the main button (e.g. a failed save). */
  status?: ReactNode;
  children: ReactNode;
};

/**
 * One wizard step: back, a subtle progress line with "2 מתוך 5", the question, the
 * content, and a bottom bar that stays in view (sticky, above the safe area). The step is a
 * form: Enter in a field means "המשך". Focus moves to the question on every step change.
 */
export function WizardShell({
  step,
  question,
  hint,
  context,
  onBack,
  backLabel,
  next,
  onSkip,
  status,
  children,
}: Props) {
  const headingId = useId();
  const hintId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The step last shown. Starts as the first step, so the first render moves nothing; an
  // effect that runs again (StrictMode) finds the same step and does nothing either.
  const shownStepRef = useRef(step);

  useEffect(() => {
    if (shownStepRef.current === step) return;
    shownStepRef.current = step;
    window.scrollTo({ top: 0 });
    headingRef.current?.focus();
  }, [step]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (next && !next.busy && !next.disabled) next.onClick();
  }

  return (
    <form
      className="wizard"
      noValidate
      onSubmit={handleSubmit}
      aria-labelledby={headingId}
      aria-describedby={hint ? hintId : undefined}
    >
      <div className="wizard-top">
        <button
          type="button"
          className="wizard-back"
          onClick={onBack}
          aria-label={backLabel}
          // While the step is busy (saving), it cannot be left from inside the wizard.
          disabled={next?.busy}
        >
          <ChevronRightIcon size={22} />
        </button>
        <div className="wizard-progress">
          <ol className="wizard-progress-bar" aria-hidden="true">
            {Array.from({ length: WIZARD_STEP_COUNT }, (_, index) => (
              <li key={index} className={index < step ? 'is-done' : undefined} />
            ))}
          </ol>
          <p className="wizard-progress-text">
            <span className="sr-only">{WIZARD_TEXTS.stepPrefix}</span>
            {WIZARD_TEXTS.progress(step)}
          </p>
        </div>
      </div>

      {/* A new key on each step replays the (reduced-motion aware) entrance. */}
      <div key={step} className="wizard-body">
        {context}
        <h1 id={headingId} ref={headingRef} className="wizard-question" tabIndex={-1}>
          {question}
        </h1>
        {hint && (
          <p id={hintId} className="wizard-hint">
            {hint}
          </p>
        )}
        <div className="wizard-content">{children}</div>
      </div>

      {(next || onSkip) && (
        <div className="wizard-bar">
          {status && <div className="wizard-bar-status">{status}</div>}
          {next && (
            <button
              type="submit"
              className="btn btn-primary wizard-next"
              aria-busy={next.busy || undefined}
              disabled={next.busy || next.disabled}
            >
              {next.label}
            </button>
          )}
          {onSkip && (
            <button type="button" className="btn btn-ghost wizard-skip" onClick={onSkip}>
              {WIZARD_TEXTS.skip}
            </button>
          )}
        </div>
      )}
    </form>
  );
}
