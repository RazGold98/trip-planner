import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/request';
import { listTrips, type Trip } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { DeleteTripButton } from '../components/DeleteTripButton';
import { PhotoCredit } from '../components/destinations/DestinationPhoto';
import { useDestinationImage } from '../components/destinations/useDestinationImage';
import { FlagChip } from '../components/flags/CountryFlag';
import {
  BedIcon,
  CalendarIcon,
  ChevronLeftIcon,
  HelpCircleIcon,
  PlusIcon,
} from '../components/icons/Icons';
import { TripIntroModal } from '../components/TripIntroModal';
import { formatErrorMessage } from '../utils/errors';
import { formatTripDate as formatDate } from '../utils/format';
import { hasSeenIntro } from '../utils/intro-storage';
import './HomePage.css';
import { destinationTitle } from '../utils/destination-form';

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

  const hasTrips = tripsState.status === 'ready' && tripsState.trips.length > 0;

  return (
    <>
      <AppHeader />
      <main className="home-main" dir="rtl">
        <section className="trips-section" aria-labelledby="trips-heading">
          <div className="trips-section-header">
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
              {hasTrips && (
                <Link
                  to="/trips/new"
                  className="btn btn-primary trips-plan-button"
                  onClick={handlePlanClick}
                >
                  <PlusIcon size={18} />
                  טיול חדש
                </Link>
              )}
            </div>
          </div>

          {tripsState.status === 'loading' && (
            <div role="status">
              <span className="sr-only">טוען טיולים…</span>
              <ul className="trips-list" aria-hidden="true">
                {[0, 1, 2].map((i) => (
                  <li key={i} className="trip-card-item">
                    <div className="trip-card trip-card-skeleton skeleton" />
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
              <p className="trips-empty-title">עוד אין לך טיולים</p>
              <Link
                to="/trips/new"
                className="btn btn-primary trips-plan-button"
                onClick={handlePlanClick}
              >
                <PlusIcon size={18} />
                טיול חדש
              </Link>
            </div>
          )}

          {hasTrips && (
            <ul className="trips-list">
              {tripsState.trips.map((trip, index) => (
                <li
                  key={trip._id}
                  className="trip-card-item animate-in"
                  style={{ '--i': index } as CSSProperties}
                >
                  <TripCard trip={trip} />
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
      {introOpen && <TripIntroModal onClose={() => setIntroOpen(false)} onStart={startNewTrip} />}
    </>
  );
}

/**
 * One trip: the destination photo as the whole card (looked up only when the card is
 * near the viewport, through the shared queue of 3), under a flat dark overlay with
 * white text and the photo credit in the corner. Without a photo (none, still
 * loading, an error or the request limit) it is a flat neutral card with the flag.
 */
function TripCard({ trip }: { trip: Trip }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const image = useDestinationImage(trip, near);
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const shown = Boolean(image && loadedUrl === image.url);

  useEffect(() => {
    const el = frameRef.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') {
      const timer = setTimeout(() => setNear(true));
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near]);

  return (
    <div ref={frameRef} className={`trip-card-frame${shown ? ' has-photo' : ''}`}>
      <Link to={`/trips/${trip._id}`} className="trip-card">
        {image && (
          <img
            className="trip-card-photo"
            src={image.url}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoadedUrl(image.url)}
          />
        )}
        <div className="trip-card-body">
          <div className="trip-card-destination">
            <FlagChip trip={trip} />
            <h3 className="trip-card-title">{destinationTitle(trip).city}</h3>
            <span className="trip-card-arrow" aria-hidden="true">
              <ChevronLeftIcon size={24} />
            </span>
          </div>
          <p className="trip-card-country">{destinationTitle(trip).country}</p>
          <p className="trip-card-meta">
            <CalendarIcon size={15} />
            <span>
              <time dateTime={trip.startDate}>{formatDate(trip.startDate)}</time>
              {' – '}
              <time dateTime={trip.endDate}>{formatDate(trip.endDate)}</time>
            </span>
          </p>
          <p className="trip-card-meta">
            <BedIcon size={15} />
            <span>{trip.hotelName}</span>
          </p>
        </div>
      </Link>
      {shown && image && <PhotoCredit image={image} />}
    </div>
  );
}
