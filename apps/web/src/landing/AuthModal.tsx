import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../auth/useAuth';
import { formatErrorMessage } from '../utils/errors';
import type { AuthMode } from './auth-route';

const TEXT = {
  login: {
    title: 'התחברות',
    submit: 'התחבר',
    loading: 'מתחבר…',
    togglePrompt: 'אין לך חשבון?',
    toggleAction: 'להרשמה',
    fallbackError: 'ההתחברות נכשלה',
  },
  register: {
    title: 'הרשמה',
    submit: 'הירשם',
    loading: 'נרשם…',
    togglePrompt: 'כבר יש לך חשבון?',
    toggleAction: 'להתחברות',
    fallbackError: 'ההרשמה נכשלה',
  },
} as const;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Props = {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  onClose: () => void;
  /** After a successful login or register. */
  onSuccess: () => void;
};

/**
 * Login / register in a dialog: focus moves to the email field and is trapped, Escape
 * and the overlay close it, focus returns to the button that opened it. The server's
 * messages (wrong password, too many attempts, registration closed) are shown as is.
 */
export function AuthModal({ mode, onModeChange, onClose, onSuccess }: Props) {
  const { login, register } = useAuth();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const text = TEXT[mode];

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    emailRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') await login(email, password);
      else await register(email, password);
      onSuccess();
    } catch (err) {
      setError(formatErrorMessage(err, text.fallbackError));
      setSubmitting(false);
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panelRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="lp lp-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="lp-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <button type="button" className="lp-modal-close" aria-label="סגירה" onClick={onClose}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M6 6l12 12M18 6 6 18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <div className="lp-tabs" role="group" aria-label="בחירה בין התחברות להרשמה">
          {(['login', 'register'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              className="lp-tab"
              aria-pressed={mode === tab}
              disabled={submitting}
              onClick={() => {
                onModeChange(tab);
                setError(null);
              }}
            >
              {TEXT[tab].title}
            </button>
          ))}
        </div>

        <h2 id={titleId} className="lp-modal-title">
          {text.title}
        </h2>

        <form className="lp-form" onSubmit={handleSubmit}>
          <div className="lp-field">
            <label htmlFor="lp-email">אימייל</label>
            <input
              ref={emailRef}
              id="lp-email"
              name="email"
              type="email"
              dir="ltr"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className="lp-field">
            <label htmlFor="lp-password">סיסמה</label>
            <input
              id="lp-password"
              name="password"
              type="password"
              dir="ltr"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'register' ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
              aria-describedby={mode === 'register' ? 'lp-password-hint' : undefined}
            />
            {mode === 'register' && (
              <p id="lp-password-hint" className="lp-hint">
                לפחות 8 תווים
              </p>
            )}
          </div>

          {error && (
            <p className="lp-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="lp-btn lp-btn-primary lp-submit" disabled={submitting}>
            {submitting ? text.loading : text.submit}
          </button>
        </form>

        <p className="lp-toggle">
          {text.togglePrompt}{' '}
          <button
            type="button"
            className="lp-link"
            onClick={() => {
              onModeChange(mode === 'login' ? 'register' : 'login');
              setError(null);
            }}
            disabled={submitting}
          >
            {text.toggleAction}
          </button>
        </p>
      </div>
    </div>,
    document.body,
  );
}
