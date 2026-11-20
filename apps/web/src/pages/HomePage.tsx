import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { API_BASE } from '../config';
import { formatErrorMessage } from '../utils/errors';
import './HomePage.css';

type Me = { id: string; email: string };

type State =
  { status: 'loading' } | { status: 'ready'; me: Me } | { status: 'error'; message: string };

export function HomePage() {
  const { token, logout } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();

    async function loadMe() {
      try {
        const res = await fetch(`${API_BASE}/me`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (res.status === 401) {
          // Token expired or invalid: clearing it sends ProtectedRoute back to /login.
          logout();
          return;
        }
        if (!res.ok) {
          throw new Error(`שגיאה בטעינת המשתמש (${res.status})`);
        }

        const me = (await res.json()) as Me;
        setState({ status: 'ready', me });
      } catch (err) {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: formatErrorMessage(err, 'שגיאה בטעינת המשתמש') });
      }
    }

    void loadMe();
    return () => controller.abort();
  }, [token, logout]);

  return (
    <main className="home-page" dir="rtl">
      <header className="home-header">
        <h1 className="home-title">Trip Planner</h1>
        <button type="button" className="home-logout" onClick={logout}>
          התנתק
        </button>
      </header>

      {state.status === 'loading' && (
        <p className="home-muted" role="status">
          טוען…
        </p>
      )}

      {state.status === 'ready' && (
        <p>
          מחובר כ־
          <bdi className="home-email" dir="ltr">
            {state.me.email}
          </bdi>
        </p>
      )}

      {state.status === 'error' && (
        <p className="home-error" role="alert">
          {state.message}
        </p>
      )}
    </main>
  );
}
