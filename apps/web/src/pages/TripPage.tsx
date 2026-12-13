import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/request';
import { getTrip, type Trip } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { AttractionsBank } from '../components/AttractionsBank';
import { ScheduleDock } from '../components/schedule/ScheduleDock';
import { ScheduleProvider } from '../components/schedule/ScheduleProvider';
import { NARROW_QUERY, useMediaQuery } from '../components/schedule/useMediaQuery';
import { MobileTrip } from '../components/trip/MobileTrip';
import { DayMap } from '../components/daymap/DayMap';
import { DeleteTripButton } from '../components/DeleteTripButton';
import { HeroPhoto, PhotoCredit } from '../components/destinations/DestinationPhoto';
import { useDestinationImage } from '../components/destinations/useDestinationImage';
import { FlagChip } from '../components/flags/CountryFlag';
import { BedIcon, CalendarIcon, HeartIcon, NoteIcon, PencilIcon } from '../components/icons/Icons';
import { MoreMenu } from '../components/MoreMenu';
import { interestLabel, purposeLabel } from '../i18n/trip-labels';
import { isJustCreated } from '../utils/build-schedule';
import { formatTripDate } from '../utils/format';
import { tripDays } from '../utils/trip-days';
import { tripLength, tripLengthText } from '../utils/trip-order';
import { parseTripView } from '../utils/trip-tabs';
import './TripPage.css';
import { destinationTitle } from '../utils/destination-form';

type TripState =
  | { status: 'loading' }
  | { status: 'ready'; trip: Trip }
  | { status: 'not-found' }
  | { status: 'error' };

export function TripPage() {
  const { id = '' } = useParams<{ id: string }>();
  // A new key per trip id resets all state when moving between trips.
  return <TripView key={id} id={id} />;
}

function TripView({ id }: { id: string }) {
  const { token, logout } = useAuth();
  const [state, setState] = useState<TripState>({ status: 'loading' });
  const location = useLocation();
  const navigate = useNavigate();
  // The new-trip form's one-time flag, read once. Then it is removed from the history
  // entry: the browser keeps location state across a reload, and a reload must not build.
  const [justCreated] = useState(() => isJustCreated(location.state));
  useEffect(() => {
    if (justCreated) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [justCreated, navigate, location.pathname, location.search]);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();

    getTrip(token, id, { signal: controller.signal })
      .then((trip) => {
        if (!controller.signal.aborted) setState({ status: 'ready', trip });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          // Token expired or invalid: clearing it sends ProtectedRoute back to /login.
          logout();
          return;
        }
        // 400 is an invalid id: for the user that is the same as a missing trip.
        const missing = err instanceof ApiError && (err.status === 404 || err.status === 400);
        setState({ status: missing ? 'not-found' : 'error' });
      });

    return () => controller.abort();
  }, [token, id, logout]);

  // Phones: the trip as tabs (its own compact header and a bottom tab bar).
  const narrow = useMediaQuery(NARROW_QUERY);
  if (narrow && state.status === 'ready' && token) {
    const { trip } = state;
    const { day } = parseTripView(location.search, tripDays(trip.startDate, trip.endDate).length);
    return (
      <main className="trip-page-mobile" dir="rtl">
        <ScheduleProvider token={token} trip={trip} autoBuild={justCreated} initialDay={day}>
          <MobileTrip trip={trip} token={token} />
        </ScheduleProvider>
      </main>
    );
  }

  return (
    <>
      <AppHeader />
      <main
        className={`page trip-page${state.status === 'ready' ? ' has-schedule' : ''}`}
        dir="rtl"
      >
        {state.status === 'loading' && (
          <div className="trip-page-skeleton" role="status">
            <span className="sr-only">טוען טיול…</span>
            <div className="trip-hero" aria-hidden="true">
              <span className="skeleton skeleton-title" style={{ height: 34, width: '55%' }} />
              <span className="trip-hero-meta-skeleton">
                <span className="skeleton skeleton-line" style={{ width: 180 }} />
                <span className="skeleton skeleton-line" style={{ width: 150 }} />
              </span>
            </div>
            <div className="card trip-details" aria-hidden="true">
              <span className="skeleton skeleton-line" style={{ width: '35%' }} />
              <span className="skeleton skeleton-line" style={{ width: '70%' }} />
              <span className="skeleton skeleton-line" style={{ width: '50%' }} />
            </div>
          </div>
        )}

        {state.status === 'not-found' && (
          <section className="card trip-page-message">
            <h1 className="trip-page-title">הטיול לא נמצא</h1>
            <Link to="/" className="btn btn-secondary">
              חזרה לטיולים שלי
            </Link>
          </section>
        )}

        {state.status === 'error' && (
          <section className="card trip-page-message">
            <p className="trip-page-error" role="alert">
              משהו השתבש, נסה שוב
            </p>
            <Link to="/" className="btn btn-secondary">
              חזרה לטיולים שלי
            </Link>
          </section>
        )}

        {state.status === 'ready' && token && (
          <ScheduleProvider token={token} trip={state.trip} autoBuild={justCreated}>
            <div className="trip-layout">
              <div className="trip-main">
                <TripDetails trip={state.trip} />
                <AttractionsBank key={state.trip._id} token={token} tripId={state.trip._id} />
              </div>
              <ScheduleDock tripId={state.trip._id} />
            </div>
          </ScheduleProvider>
        )}
      </main>
    </>
  );
}

function TripDetails({ trip }: { trip: Trip }) {
  const navigate = useNavigate();
  // A free destination photo (Wikimedia); without one, the hero is flat charcoal.
  const photo = useDestinationImage(trip);
  // Long names get a smaller title so it stays within two balanced lines.
  const title = destinationTitle(trip);
  const titleLength = Array.from(`${title.city}, ${title.country}`).length;
  const titleSize = titleLength > 26 ? ' is-xlong' : titleLength > 16 ? ' is-long' : '';

  return (
    <>
      <section
        className={`trip-hero animate-in${photo ? ' trip-hero-has-photo' : ''}`}
        aria-labelledby="trip-title"
      >
        {photo && <HeroPhoto image={photo} />}
        <div className="trip-hero-top">
          <div className="trip-details-actions">
            <Link to={`/trips/${trip._id}/edit`} className="btn btn-sm trip-hero-edit">
              <PencilIcon size={16} />
              ערוך טיול
            </Link>
            <MoreMenu className="trip-hero-more" label="פעולות נוספות לטיול">
              <DeleteTripButton
                tripId={trip._id}
                onDeleted={() => navigate('/', { replace: true })}
              />
            </MoreMenu>
          </div>
        </div>

        <div className="trip-hero-main">
          <div className="trip-hero-destination">
            <span className="trip-hero-flag">
              <FlagChip trip={trip} />
            </span>
            <h1 id="trip-title" className={`trip-page-title trip-hero-title${titleSize}`}>
              {title.city}, {title.country}
            </h1>
          </div>

          <dl className="trip-hero-meta">
            <div className="trip-hero-meta-item">
              <dt>
                <CalendarIcon size={18} />
                <span className="sr-only">תאריכים</span>
              </dt>
              <dd>
                <time dateTime={trip.startDate}>{formatTripDate(trip.startDate)}</time>
                {' – '}
                <time dateTime={trip.endDate}>{formatTripDate(trip.endDate)}</time>
                {' · '}
                {tripLengthText(tripLength(trip))}
              </dd>
            </div>

            <div className="trip-hero-meta-item">
              <dt>
                <BedIcon size={18} />
                <span className="sr-only">מלון</span>
              </dt>
              <dd>
                <span className="trip-details-hotel">{trip.hotelName}</span>
                {trip.hotelAddress && (
                  <span className="trip-details-address">{trip.hotelAddress}</span>
                )}
              </dd>
            </div>
          </dl>

          {trip.purposes.length > 0 && (
            <ul className="trip-hero-purposes" aria-label="מטרות">
              {trip.purposes.map((purpose) => (
                <li key={purpose} className="trip-hero-purpose">
                  {purposeLabel(purpose)}
                </li>
              ))}
            </ul>
          )}
        </div>
        {photo && <PhotoCredit image={photo} />}
      </section>

      <DayMap tripId={trip._id} hotelName={trip.hotelName} />

      {(trip.interests.length > 0 || trip.notes) && (
        <section className="card trip-details animate-in" style={{ '--i': 1 } as CSSProperties}>
          <dl className="trip-details-list">
            {trip.interests.length > 0 && (
              <div className="trip-details-row">
                <dt>
                  <HeartIcon size={16} />
                  תחומי עניין
                </dt>
                <dd>
                  <ul className="trip-details-tags">
                    {trip.interests.map((interest) => (
                      <li key={interest} className="trip-details-tag">
                        {interestLabel(interest)}
                      </li>
                    ))}
                  </ul>
                </dd>
              </div>
            )}

            {trip.notes && (
              <div className="trip-details-row">
                <dt>
                  <NoteIcon size={16} />
                  הערות
                </dt>
                <dd className="trip-details-notes">{trip.notes}</dd>
              </div>
            )}
          </dl>
        </section>
      )}
    </>
  );
}
