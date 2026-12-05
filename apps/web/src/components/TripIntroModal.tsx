import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { hasSeenIntro, setIntroSeen } from '../utils/intro-storage';
import {
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  MapPinIcon,
  SendIcon,
  StarIcon,
} from './icons/Icons';
import './TripIntroModal.css';

type Step = { art: ReactNode; title: string; text: string; soon?: boolean };

/** A thin line icon on a light gray circle (decorative: the title says it). */
function StepIcon({ children }: { children: ReactNode }) {
  return (
    <span className="intro-icon" aria-hidden="true">
      {children}
    </span>
  );
}

const STEPS: Step[] = [
  {
    art: (
      <StepIcon>
        <MapPinIcon size={44} strokeWidth={1.25} />
      </StepIcon>
    ),
    title: 'בוחרים יעד ומלון',
    text: 'מתחילים בהקלדת שם המלון ובוחרים אותו מהרשימה. כך נדע בדיוק איפה אתם מתארחים ונחפש אטרקציות סביבו.',
  },
  {
    art: (
      <StepIcon>
        <CalendarIcon size={44} strokeWidth={1.25} />
      </StepIcon>
    ),
    title: 'מגדירים תאריכים והעדפות',
    text: 'בוחרים תאריכים, מטרת טיול ותחומי עניין, כמו מסעדות, חיי לילה, מוזיאונים או טבע.',
  },
  {
    art: (
      <StepIcon>
        <StarIcon size={44} strokeWidth={1.25} />
      </StepIcon>
    ),
    title: 'מקבלים בנק אטרקציות',
    text: 'תראו מקומות אמיתיים מ-Google סביב המלון, עם מרחק ממנו. אפשר לסנן לפי קטגוריה ולשנות רדיוס.',
  },
  {
    art: (
      <StepIcon>
        <SendIcon size={44} strokeWidth={1.25} />
      </StepIcon>
    ),
    title: 'בונים לוח זמנים ושולחים לטלגרם',
    text: 'בקרוב: תסדרו את המקומות ליום-יום ותשלחו את הלו"ז לבוט הטלגרם שלנו.',
    soon: true,
  },
];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  /** Closes without going anywhere (X, Escape, backdrop). */
  onClose: () => void;
  /** "בואו נתחיל" or "דלג": continue to the new-trip form. */
  onStart: () => void;
};

/**
 * "How it works" guide shown before creating a trip: one step per screen.
 * Accessible dialog: focus moves in and is trapped, Escape and the backdrop close it,
 * focus returns to the element that opened it, and the page behind does not scroll.
 */
export function TripIntroModal({ onClose, onStart }: Props) {
  const titleId = useId();
  const textId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<'next' | 'prev'>('next');
  const [dontShowAgain, setDontShowAgain] = useState(hasSeenIntro);

  const step = STEPS[index];
  const isLast = index === STEPS.length - 1;

  // Focus in on open, back to the opener on close; lock page scroll meanwhile.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  function goTo(next: number) {
    if (next === index || next < 0 || next >= STEPS.length) return;
    setDirection(next > index ? 'next' : 'prev');
    setIndex(next);
  }

  function handleDontShowAgain(checked: boolean) {
    setDontShowAgain(checked);
    setIntroSeen(checked);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;

    // Focus trap: wrap around between the first and last focusable elements.
    const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panelRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="intro-backdrop"
      onMouseDown={(event) => {
        // Only a press on the backdrop itself closes (not a drag that ends there).
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="intro-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        tabIndex={-1}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <button type="button" className="intro-close" aria-label="סגירה" onClick={onClose}>
          <CloseIcon size={20} />
        </button>

        <div key={index} className={`intro-step intro-step-${direction}`}>
          <div className="intro-art">
            {step.art}
            {step.soon && <span className="intro-soon">בקרוב</span>}
          </div>
          <div className="intro-body">
            <p className="intro-counter" aria-live="polite">
              שלב {index + 1} מתוך {STEPS.length}
            </p>
            <h2 id={titleId} className="intro-title">
              {step.title}
            </h2>
            <p id={textId} className="intro-text">
              {step.text}
            </p>
            {isLast && (
              <label className="intro-dont-show">
                <input
                  type="checkbox"
                  checked={dontShowAgain}
                  onChange={(event) => handleDontShowAgain(event.target.checked)}
                />
                אל תציגו שוב
              </label>
            )}
          </div>
        </div>

        <div className="intro-dots">
          {STEPS.map((s, i) => (
            <button
              key={s.title}
              type="button"
              className="intro-dot"
              aria-label={`שלב ${i + 1}`}
              aria-current={i === index ? 'step' : undefined}
              onClick={() => goTo(i)}
            />
          ))}
        </div>

        <div className="intro-actions">
          <div className="intro-actions-main">
            {index > 0 ? (
              <button
                type="button"
                className="btn btn-secondary intro-prev"
                onClick={() => goTo(index - 1)}
              >
                <ChevronRightIcon size={18} />
                הקודם
              </button>
            ) : (
              <span className="intro-prev-placeholder" aria-hidden="true" />
            )}
            {isLast ? (
              <button type="button" className="btn btn-primary intro-next" onClick={onStart}>
                בואו נתחיל
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary intro-next"
                onClick={() => goTo(index + 1)}
              >
                הבא
                <ChevronLeftIcon size={18} />
              </button>
            )}
          </div>
          {!isLast && (
            <button type="button" className="btn btn-ghost btn-sm intro-skip" onClick={onStart}>
              דלג
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
