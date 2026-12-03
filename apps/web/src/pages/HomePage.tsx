import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/request';
import { listTrips, type Trip } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { DeleteTripButton } from '../components/DeleteTripButton';
import { TripCardCover } from '../components/destinations/DestinationPhoto';
import { FlagChip } from '../components/flags/CountryFlag';
import { DestinationPin } from '../components/icons/DestinationPin';
import { BedIcon, CalendarIcon, HelpCircleIcon, PlusIcon } from '../components/icons/Icons';
import { EmptyTripsIllustration } from '../components/illustrations/EmptyTripsIllustration';
import { GlobePanel } from '../components/illustrations/GlobePanel';
import { TripIntroModal } from '../components/TripIntroModal';
import { purposeLabel } from '../i18n/trip-labels';
import { formatErrorMessage } from '../utils/errors';
import { formatTripDate as formatDate } from '../utils/format';
import { hasSeenIntro } from '../utils/intro-storage';
import './HomePage.css';

type TripsState =
  { status: 'loading' } | { status: 'ready'; trips: Trip[] } | { status: 'error'; message: string };

export function HomePage() {
  const navigate = useNavigate();
  const [introOpen, setIntroOpen] = useState(false);

  /**
   * "תכנן טיול" stays a real link (new tab, middle click). A plain click opens the
   * "how it works" guide first, unless the user chose "אל תציגו שוב".
   */
  function handlePlanClick(event: MouseEvent<HTMLAnchorElement>) {
    const modified =
      event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (modified || hasSeenIntro()) return;
    event.preventDefault();
    setIntroOpen(true);
  }

  function startNewTrip() {
    setIntroOpen(false);
    navigate('/trips/new');
  }

  const { token, logout } = useAuth();
  const [tripsState, setTripsState] = useState<TripsState>({ status: 'loading' });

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

  /** Removes the deleted trip from the list without reloading it. */
  function handleTripDeleted(id: string) {
    setTripsState((current) =>
      current.status === 'ready'
        ? { status: 'ready', trips: current.trips.filter((trip) => trip._id !== id) }
        : current,
    );
  }

  return (
    <>
      <AppHeader />
      <div className="home-layout" dir="rtl">
        <main className="home-main">
          <section className="trips-section" aria-labelledby="trips-heading">
            <div className="home-hero trips-section-header">
              <h2 id="trips-heading" className="trips-heading">
                הטיולים שלי
              </h2>
              <div className="trips-header-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm trips-intro-link"
                  onClick={() => setIntroOpen(true)}
                >
                  <HelpCircleIcon size={16} />
                  איך זה עובד?
                </button>
                {tripsState.status === 'ready' && tripsState.trips.length > 0 && (
                  <Link
                    to="/trips/new"
                    className="btn btn-primary trips-plan-button"
                    onClick={handlePlanClick}
                  >
                    <PlusIcon size={18} />
                    תכנן טיול
                  </Link>
                )}
              </div>
            </div>

            {tripsState.status === 'loading' && (
              <div role="status">
                <span className="sr-only">טוען טיולים…</span>
                <ul className="trips-list" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => (
                    <li key={i} className="trip-card-item">
                      <div className="trip-card trip-card-skeleton">
                        <span className="skeleton skeleton-title" />
                        <span className="skeleton skeleton-line" style={{ width: '45%' }} />
                        <span className="skeleton skeleton-line" style={{ width: '70%' }} />
                        <span className="trip-card-skeleton-tags">
                          <span className="skeleton skeleton-line" />
                          <span className="skeleton skeleton-line" />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {tripsState.status === 'error' && (
              <p className="home-error" role="alert">
                {tripsState.message}
              </p>
            )}

            {tripsState.status === 'ready' && tripsState.trips.length === 0 && (
              <div className="trips-empty animate-in">
                <EmptyTripsIllustration />
                <p>עוד אין לך טיולים</p>
                <Link
                  to="/trips/new"
                  className="btn btn-primary trips-plan-button"
                  onClick={handlePlanClick}
                >
                  <PlusIcon size={18} />
                  תכנן טיול
                </Link>
              </div>
            )}

            {tripsState.status === 'ready' && tripsState.trips.length > 0 && (
              <ul className="trips-list">
                {tripsState.trips.map((trip, index) => (
                  <li
                    key={trip._id}
                    className="trip-card-item animate-in"
                    style={{ '--i': index } as CSSProperties}
                  >
                    <Link to={`/trips/${trip._id}`} className="trip-card">
                      <TripCardCover trip={trip} />
                      <div className="trip-card-destination">
                        <DestinationPin size="sm" />
                        <h3 className="trip-card-title">
                          {trip.destinationCity}, {trip.destinationCountry}
                        </h3>
                        <FlagChip trip={trip} />
                      </div>
                      <p className="trip-card-hotel">
                        <BedIcon size={16} />
                        <span>{trip.hotelName}</span>
                      </p>
                      <p className="trip-card-dates">
                        <CalendarIcon size={16} />
                        <span>
                          <time dateTime={trip.startDate}>{formatDate(trip.startDate)}</time>
                          {' – '}
                          <time dateTime={trip.endDate}>{formatDate(trip.endDate)}</time>
                        </span>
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
                    <div className="trip-card-actions">
                      <DeleteTripButton
                        tripId={trip._id}
                        onDeleted={() => handleTripDeleted(trip._id)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </main>

        <aside className="home-visual">
          <GlobePanel className="home-globe" />
        </aside>
      </div>
      {introOpen && <TripIntroModal onClose={() => setIntroOpen(false)} onStart={startNewTrip} />}
    </>
  );
}
