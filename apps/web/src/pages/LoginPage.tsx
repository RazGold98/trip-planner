import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { formatErrorMessage } from '../utils/errors';
import { GlobePanel } from '../components/illustrations/GlobePanel';
import { LandingSections } from '../components/landing/LandingSections';
import { LogoMark } from '../components/illustrations/LogoMark';
import './LoginPage.css';

type Mode = 'login' | 'register';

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

export function LoginPage() {
  const { token, login, register } = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (token) {
    return <Navigate to="/" replace />;
  }

  const text = TEXT[mode];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(email, password);
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(formatErrorMessage(err, text.fallbackError));
      setSubmitting(false);
    }
  }

  function toggleMode() {
    setMode((current) => (current === 'login' ? 'register' : 'login'));
    setError(null);
  }

  /** "להתחברות או הרשמה" at the bottom: back to the card, focus on the email field. */
  function goToLogin() {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document
      .getElementById('login-card')
      ?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    document.getElementById('email')?.focus({ preventScroll: true });
  }

  return (
    <div className="landing" dir="rtl">
      <main>
        <div className="login-page">
          <section
            id="login-card"
            className="login-card animate-in"
            dir="rtl"
            aria-labelledby="login-title"
          >
            <span className="login-logo">
              <LogoMark size={44} />
            </span>
            <h1 id="login-title" className="login-title">
              {text.title}
            </h1>

            <form className="login-form" onSubmit={handleSubmit}>
              <div className="login-field">
                <label htmlFor="email">אימייל</label>
                <input
                  id="email"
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

              <div className="login-field">
                <label htmlFor="password">סיסמה</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  dir="ltr"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={mode === 'register' ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  aria-describedby={mode === 'register' ? 'password-hint' : undefined}
                />
                {mode === 'register' && (
                  <p id="password-hint" className="login-hint">
                    לפחות 8 תווים
                  </p>
                )}
              </div>

              {error && (
                <p className="login-error" role="alert">
                  {error}
                </p>
              )}

              <button type="submit" className="login-submit" disabled={submitting}>
                {submitting ? text.loading : text.submit}
              </button>
            </form>

            <p className="login-toggle">
              {text.togglePrompt}{' '}
              <button
                type="button"
                className="login-toggle-link"
                onClick={toggleMode}
                disabled={submitting}
              >
                {text.toggleAction}
              </button>
            </p>
          </section>
          <GlobePanel className="login-globe" variant="dark" />
          {/* Soft curve into the white page (decorative). */}
          <svg
            className="login-curve"
            viewBox="0 0 1440 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M0 0C360 70 1080 70 1440 0V101H0Z" />
          </svg>
        </div>
        <LandingSections onStart={goToLogin} />
      </main>
      <footer className="landing-footer">Trip Planner · פרויקט אישי</footer>
    </div>
  );
}
