import { useEffect, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { API_BASE } from '../config';
import { formatErrorMessage } from '../utils/errors';
import './AppHeader.css';

type Me = { id: string; email: string };

type State =
  { status: 'loading' } | { status: 'ready'; me: Me } | { status: 'error'; message: string };

/** Top bar for logged-in pages: app name, the user's email (from /me) and logout. */
export function AppHeader() {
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
    <header className="app-header" dir="rtl">
      <div className="app-header-inner">
        <span className="app-header-title">Trip Planner</span>

        <div className="app-header-user">
          {state.status === 'loading' && (
            <span className="app-header-muted" role="status">
              טוען…
            </span>
          )}

          {state.status === 'ready' && (
            <span className="app-header-email-line">
              מחובר כ־
              <bdi className="app-header-email" dir="ltr">
                {state.me.email}
              </bdi>
            </span>
          )}

          {state.status === 'error' && (
            <span className="app-header-error" role="alert">
              {state.message}
            </span>
          )}

          <button type="button" className="app-header-logout" onClick={logout}>
            התנתק
          </button>
        </div>
      </div>
    </header>
  );
}
