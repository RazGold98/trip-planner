import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/request';
import { listTrips, type Trip } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { API_BASE } from '../config';
import { purposeLabel } from '../i18n/trip-labels';
import { formatErrorMessage } from '../utils/errors';
import './HomePage.css';

type Me = { id: string; email: string };

type State =
  { status: 'loading' } | { status: 'ready'; me: Me } | { status: 'error'; message: string };

type TripsState =
  { status: 'loading' } | { status: 'ready'; trips: Trip[] } | { status: 'error'; message: string };

// Trip dates are stored as midnight UTC, so format them in UTC to keep the calendar day.
const dateFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

export function HomePage() {
  const { token, logout } = useAuth();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [tripsState, setTripsState] = useState<TripsState>({ status: 'loading' });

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

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();

    async function loadTrips(authToken: string) {
      try {
        const trips = await listTrips(authToken, { signal: controller.signal });
        setTripsState({ status: 'ready', trips });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setTripsState({
          status: 'error',
          message: formatErrorMessage(err, 'שגיאה בטעינת הטיולים'),
        });
      }
    }

    void loadTrips(token);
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

      <section className="trips-section" aria-labelledby="trips-heading">
        <div className="trips-section-header">
          <h2 id="trips-heading" className="trips-heading">
            הטיולים שלי
          </h2>
          {tripsState.status === 'ready' && tripsState.trips.length > 0 && (
            <Link to="/trips/new" className="trips-plan-button">
              תכנן טיול
            </Link>
          )}
        </div>

        {tripsState.status === 'loading' && (
          <p className="home-muted" role="status">
            טוען טיולים…
          </p>
        )}

        {tripsState.status === 'error' && (
          <p className="home-error" role="alert">
            {tripsState.message}
          </p>
        )}

        {tripsState.status === 'ready' && tripsState.trips.length === 0 && (
          <div className="trips-empty">
            <p>עוד אין לך טיולים</p>
            <Link to="/trips/new" className="trips-plan-button">
              תכנן טיול
            </Link>
          </div>
        )}

        {tripsState.status === 'ready' && tripsState.trips.length > 0 && (
          <ul className="trips-list">
            {tripsState.trips.map((trip) => (
              <li key={trip._id}>
                <Link to={`/trips/${trip._id}`} className="trip-card">
                  <h3 className="trip-card-title">
                    {trip.destinationCity}, {trip.destinationCountry}
                  </h3>
                  <p className="trip-card-hotel">{trip.hotelName}</p>
                  <p className="trip-card-dates">
                    <time dateTime={trip.startDate}>{formatDate(trip.startDate)}</time>
                    {' – '}
                    <time dateTime={trip.endDate}>{formatDate(trip.endDate)}</time>
                  </p>
                  {trip.purposes.length > 0 && (
                    <ul className="trip-tags" aria-label="מטרות הטיול">
                      {trip.purposes.map((purpose) => (
                        <li key={purpose} className="trip-tag">
                          {purposeLabel(purpose)}
                        </li>
                      ))}
                    </ul>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
