import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ApiError } from '../api/request';
import {
  createTrip,
  getTrip,
  getTripOptions,
  updateTrip,
  type CreateTripBody,
  type Trip,
  type TripOptions,
  type UpdateTripBody,
} from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { TripFormBackdrop, TripFormCredit } from '../components/backdrop/TripFormBackdrop';
import type { CanonicalDestination } from '../api/destinations';
import { DestinationAutocomplete } from '../components/DestinationAutocomplete';
import { HotelAutocomplete, type SelectedHotel } from '../components/HotelAutocomplete';
import { groupInterests, interestLabel, purposeLabel } from '../i18n/trip-labels';
import { BadgeTooltip } from '../components/BadgeTooltip';
import { HelpCircleIcon } from '../components/icons/Icons';
import { formatErrorMessage } from '../utils/errors';
import {
  checkDestination,
  DESTINATION_TEXTS,
  hotelSearchCenter,
  isDestinationChange,
} from '../utils/destination-form';
import { JUST_CREATED_STATE } from '../utils/build-schedule';
import { checkFlightTimes, FLIGHT_TEXTS } from '../utils/flight-times';
import './NewTripPage.css';

const NOTES_MAX_LENGTH = 500;

type OptionsState =
  | { status: 'loading' }
  | { status: 'ready'; options: TripOptions }
  | { status: 'error'; message: string };

/** Adds the key if missing, removes it if present. */
function toggle(list: string[], key: string): string[] {
  return list.includes(key) ? list.filter((item) => item !== key) : [...list, key];
}

/**
 * The hotel in the form. A hotel picked now has coordinates; the hotel of a trip being
 * edited has only its place id (trips do not store coordinates).
 */
type FormHotel = Omit<SelectedHotel, 'lat' | 'lng'> & Partial<Pick<SelectedHotel, 'lat' | 'lng'>>;

/** "2026-12-01T00:00:00.000Z" -> "2026-12-01" for <input type="date">. */
function toDateInput(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * PATCH body from the create body: optional fields the user emptied are sent as ""
 * so the server removes them, and a typed (not picked) hotel clears googlePlaceId.
 */
function toUpdateBody(body: CreateTripBody, destinationUnchanged = false): UpdateTripBody {
  const update: UpdateTripBody = { ...body };
  if (destinationUnchanged) {
    // Not sent: a destinationCity without its place id would clear the canonical fields.
    delete update.destinationCity;
    delete update.destinationCountry;
  }
  return {
    ...update,
    hotelAddress: body.hotelAddress ?? '',
    notes: body.notes ?? '',
    googlePlaceId: body.googlePlaceId ?? '',
    arrivalTime: body.arrivalTime ?? '',
    departureTime: body.departureTime ?? '',
  };
}

export function NewTripPage() {
  return <TripForm />;
}

type EditState =
  | { status: 'loading' }
  | { status: 'ready'; trip: Trip }
  | { status: 'not-found' }
  | { status: 'error' };

/** /trips/:id/edit: loads the trip, then shows the same form, prefilled. */
export function EditTripPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { token, logout } = useAuth();
  const [state, setState] = useState<EditState>({ status: 'loading' });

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
          logout();
          return;
        }
        const missing = err instanceof ApiError && (err.status === 404 || err.status === 400);
        setState({ status: missing ? 'not-found' : 'error' });
      });

    return () => controller.abort();
  }, [token, id, logout]);

  if (state.status === 'ready') {
    return <TripForm key={state.trip._id} initialTrip={state.trip} />;
  }

  return (
    <>
      <AppHeader />
      <TripFormBackdrop />
      <main className="page trip-form-page" dir="rtl">
        {state.status === 'loading' && (
          <section className="card trip-form-card trip-form-skeleton" role="status">
            <span className="sr-only">טוען טיול…</span>
            <span className="skeleton skeleton-title" aria-hidden="true" />
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="skeleton trip-input-skeleton" aria-hidden="true" />
            ))}
          </section>
        )}
        {state.status !== 'loading' && (
          <section className="card trip-form-card">
            <p className={state.status === 'error' ? 'trip-error' : undefined} role="alert">
              {state.status === 'not-found' ? 'הטיול לא נמצא' : 'משהו השתבש, נסה שוב'}
            </p>
            <Link to="/" className="btn btn-secondary">
              חזרה לטיולים שלי
            </Link>
          </section>
        )}
        <TripFormCredit />
      </main>
    </>
  );
}

/** The trip form: new trip without `initialTrip`, edit mode with it. */
function TripForm({ initialTrip }: { initialTrip?: Trip }) {
  const { token, logout } = useAuth();
  const navigate = useNavigate();

  const [optionsState, setOptionsState] = useState<OptionsState>({ status: 'loading' });

  const [destinationCity, setDestinationCity] = useState(initialTrip?.destinationCity ?? '');
  const [destinationCountry, setDestinationCountry] = useState(
    initialTrip?.destinationCountry ?? '',
  );
  // The city picked from the suggestions (canonical names and coordinates); null when typed.
  const [pickedDestination, setPickedDestination] = useState<CanonicalDestination | null>(null);
  // The city search is unavailable (daily cap, network): a typed city is accepted.
  const [searchUnavailable, setSearchUnavailable] = useState(false);
  const initialDestination = initialTrip
    ? {
        destinationCity: initialTrip.destinationCity,
        destinationCountry: initialTrip.destinationCountry,
        destinationPlaceId: initialTrip.destinationPlaceId,
      }
    : undefined;
  // Edit form with the destination untouched: the stored one is kept as it is.
  const destinationUnchanged =
    !pickedDestination &&
    !!initialDestination &&
    destinationCity.trim() === initialDestination.destinationCity.trim();
  const showCountryInput = searchUnavailable && !pickedDestination && !destinationUnchanged;
  // Hotel suggestions only around this point (null: from anywhere, see hotelSearchCenter).
  const hotelCenter = hotelSearchCenter({
    picked: pickedDestination,
    unchanged: destinationUnchanged,
    stored: initialTrip,
  });
  // The last picked city, to tell when a new pick changes the destination.
  const lastDestinationIdRef = useRef(initialTrip?.destinationPlaceId);
  // A new key remounts the hotel field, which forgets the cleared hotel.
  const [hotelFieldKey, setHotelFieldKey] = useState(0);
  const [hotelCleared, setHotelCleared] = useState(false);
  const [hotelName, setHotelName] = useState(initialTrip?.hotelName ?? '');
  const [hotelAddress, setHotelAddress] = useState(initialTrip?.hotelAddress ?? '');
  // The hotel picked from the suggestions (null for a typed hotel name).
  // Its placeId, lat and lng are for the request body: googlePlaceId, lat, lng.
  const [selectedHotel, setSelectedHotel] = useState<FormHotel | null>(() =>
    initialTrip?.googlePlaceId
      ? {
          placeId: initialTrip.googlePlaceId,
          name: initialTrip.hotelName,
          address: initialTrip.hotelAddress ?? '',
        }
      : null,
  );
  const [startDate, setStartDate] = useState(initialTrip ? toDateInput(initialTrip.startDate) : '');
  const [endDate, setEndDate] = useState(initialTrip ? toDateInput(initialTrip.endDate) : '');
  const [purposes, setPurposes] = useState<string[]>(initialTrip?.purposes ?? []);
  const [interests, setInterests] = useState<string[]>(initialTrip?.interests ?? []);
  const [notes, setNotes] = useState(initialTrip?.notes ?? '');
  const [arrivalTime, setArrivalTime] = useState(initialTrip?.arrivalTime ?? '');
  const [departureTime, setDepartureTime] = useState(initialTrip?.departureTime ?? '');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();

    async function loadOptions(authToken: string) {
      try {
        const options = await getTripOptions(authToken, { signal: controller.signal });
        setOptionsState({ status: 'ready', options });
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setOptionsState({
          status: 'error',
          message: formatErrorMessage(err, 'שגיאה בטעינת האפשרויות'),
        });
      }
    }

    void loadOptions(token);
    return () => controller.abort();
  }, [token, logout]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) return;
    setError(null);

    const destination = checkDestination({
      text: destinationCity,
      country: destinationCountry,
      picked: pickedDestination,
      fallback: searchUnavailable,
      initial: initialDestination,
    });
    if (!destination.ok) {
      setError(destination.message);
      document.getElementById('destinationCity')?.focus();
      return;
    }
    if (endDate < startDate) {
      setError('תאריך הסיום לא יכול להיות לפני תאריך ההתחלה');
      return;
    }
    if (purposes.length === 0) {
      setError('יש לבחור לפחות מטרה אחת');
      return;
    }
    const times = checkFlightTimes(arrivalTime, departureTime, startDate, endDate);
    if (!times.ok) {
      setError(times.message);
      return;
    }

    const body: CreateTripBody = {
      ...(destination.mode === 'unchanged'
        ? {
            destinationCity: initialTrip?.destinationCity ?? '',
            destinationCountry: initialTrip?.destinationCountry ?? '',
          }
        : destination.body),
      hotelName: hotelName.trim(),
      startDate,
      endDate,
      purposes,
      interests,
    };
    const trimmedAddress = hotelAddress.trim();
    if (trimmedAddress) body.hotelAddress = trimmedAddress;
    const trimmedNotes = notes.trim();
    if (trimmedNotes) body.notes = trimmedNotes;
    if (arrivalTime.trim()) body.arrivalTime = arrivalTime.trim();
    if (departureTime.trim()) body.departureTime = departureTime.trim();
    if (selectedHotel) {
      body.googlePlaceId = selectedHotel.placeId;
      body.lat = selectedHotel.lat;
      body.lng = selectedHotel.lng;
    }

    setSubmitting(true);
    try {
      const trip = initialTrip
        ? await updateTrip(
            token,
            initialTrip._id,
            toUpdateBody(body, destination.mode === 'unchanged'),
          )
        : await createTrip(token, body);
      // A new trip: the trip page builds a first schedule once (a one-time flag).
      navigate(`/trips/${trip._id}`, initialTrip ? undefined : { state: JUST_CREATED_STATE });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(formatErrorMessage(err, 'שמירת הטיול נכשלה'));
      setSubmitting(false);
    }
  }

  function handleDestinationPick(picked: CanonicalDestination | null) {
    setPickedDestination(picked);
    if (!picked) return;
    setDestinationCountry(picked.countryHe);
    // The chosen hotel (and its address) belonged to the old city: clear them and say why.
    if (isDestinationChange(lastDestinationIdRef.current, picked.placeId) && selectedHotel) {
      setSelectedHotel(null);
      setHotelName('');
      setHotelAddress('');
      setHotelFieldKey((key) => key + 1);
      setHotelCleared(true);
    }
    lastDestinationIdRef.current = picked.placeId;
  }

  function handleHotelSelect(hotel: FormHotel | null) {
    setSelectedHotel(hotel);
    // Fill the address from the picked suggestion; the user can still edit it.
    if (hotel?.address) setHotelAddress(hotel.address);
  }

  function togglePurpose(key: string) {
    setPurposes((current) => toggle(current, key));
    setError(null);
  }

  function toggleInterest(key: string) {
    setInterests((current) => toggle(current, key));
  }

  return (
    <>
      <AppHeader />
      <TripFormBackdrop />
      <main className="page trip-form-page">
        <section
          className="card trip-form-card animate-in"
          dir="rtl"
          aria-labelledby="trip-form-title"
        >
          <h1 id="trip-form-title" className="trip-form-title">
            {initialTrip ? 'עריכת טיול' : 'תכנון טיול'}
          </h1>

          <form className="trip-form" onSubmit={handleSubmit}>
            <div className="trip-field">
              <span className="trip-time-label">
                <label htmlFor="destinationCity">{DESTINATION_TEXTS.label}</label>
                <BadgeTooltip className="trip-time-help" text={DESTINATION_TEXTS.tooltip}>
                  <HelpCircleIcon size={15} />
                  <span className="sr-only">{DESTINATION_TEXTS.tooltipButton}</span>
                </BadgeTooltip>
              </span>
              <DestinationAutocomplete
                id="destinationCity"
                value={destinationCity}
                onChange={(text) => {
                  setDestinationCity(text);
                  setError(null);
                }}
                onPick={handleDestinationPick}
                onUnavailable={setSearchUnavailable}
                initiallyPicked={!!initialTrip?.destinationPlaceId}
                describedBy={showCountryInput ? 'destination-fallback-note' : undefined}
                disabled={submitting}
              />
              {pickedDestination && (
                <p className="trip-hint trip-selected-hotel">
                  {DESTINATION_TEXTS.picked}{' '}
                  <bdi>
                    {pickedDestination.cityHe}, {pickedDestination.countryHe}
                  </bdi>
                </p>
              )}
              {destinationUnchanged && initialTrip?.destinationPlaceId && (
                <p className="trip-hint trip-selected-hotel">
                  {DESTINATION_TEXTS.picked}{' '}
                  <bdi>
                    {initialTrip.destinationCity}, {initialTrip.destinationCountry}
                  </bdi>
                </p>
              )}
              {showCountryInput && (
                <p id="destination-fallback-note" className="trip-hint trip-destination-note">
                  {DESTINATION_TEXTS.fallbackNote}
                </p>
              )}
            </div>

            {showCountryInput && (
              <div className="trip-field">
                <label htmlFor="destinationCountry">{DESTINATION_TEXTS.countryLabel}</label>
                <input
                  id="destinationCountry"
                  name="destinationCountry"
                  type="text"
                  required
                  maxLength={100}
                  value={destinationCountry}
                  onChange={(e) => setDestinationCountry(e.target.value)}
                  disabled={submitting}
                />
              </div>
            )}

            <div className="trip-field">
              <label htmlFor="hotelName">שם המלון</label>
              <HotelAutocomplete
                key={hotelFieldKey}
                id="hotelName"
                required
                value={hotelName}
                onChange={(text) => {
                  setHotelName(text);
                  setHotelCleared(false);
                }}
                onSelect={handleHotelSelect}
                initiallySelected={selectedHotel !== null}
                near={hotelCenter}
                disabled={submitting}
              />
              {hotelCleared && (
                <p className="trip-hint trip-destination-note" role="status">
                  {DESTINATION_TEXTS.hotelCleared}
                </p>
              )}
              {selectedHotel && (
                <p className="trip-hint trip-selected-hotel">
                  נבחר: <bdi>{selectedHotel.address || selectedHotel.name}</bdi>
                </p>
              )}
            </div>

            <div className="trip-field">
              <label htmlFor="hotelAddress">
                כתובת המלון <span className="trip-optional">(לא חובה)</span>
              </label>
              <input
                id="hotelAddress"
                name="hotelAddress"
                type="text"
                value={hotelAddress}
                onChange={(e) => setHotelAddress(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="trip-field">
              <label htmlFor="startDate">תאריך התחלה</label>
              <input
                id="startDate"
                name="startDate"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="trip-field">
              <label htmlFor="endDate">תאריך סיום</label>
              <input
                id="endDate"
                name="endDate"
                type="date"
                required
                min={startDate || undefined}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="trip-times">
              <div className="trip-field">
                <span className="trip-time-label">
                  <label htmlFor="arrivalTime">
                    {FLIGHT_TEXTS.arrival} <span className="trip-optional">(לא חובה)</span>
                  </label>
                  <BadgeTooltip className="trip-time-help" text={FLIGHT_TEXTS.tooltip}>
                    <HelpCircleIcon size={15} />
                    <span className="sr-only">למה זה עוזר</span>
                  </BadgeTooltip>
                </span>
                <input
                  id="arrivalTime"
                  name="arrivalTime"
                  type="time"
                  step={300}
                  value={arrivalTime}
                  onChange={(e) => setArrivalTime(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="trip-field">
                <span className="trip-time-label">
                  <label htmlFor="departureTime">
                    {FLIGHT_TEXTS.departure} <span className="trip-optional">(לא חובה)</span>
                  </label>
                  <BadgeTooltip className="trip-time-help" text={FLIGHT_TEXTS.tooltip}>
                    <HelpCircleIcon size={15} />
                    <span className="sr-only">למה זה עוזר</span>
                  </BadgeTooltip>
                </span>
                <input
                  id="departureTime"
                  name="departureTime"
                  type="time"
                  step={300}
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>

            {optionsState.status === 'loading' && (
              <div className="trip-options-skeleton" role="status">
                <span className="sr-only">טוען אפשרויות…</span>
                {[72, 96, 64, 110, 80, 90].map((width, i) => (
                  <span
                    key={i}
                    className="skeleton trip-chip-skeleton"
                    style={{ width }}
                    aria-hidden="true"
                  />
                ))}
              </div>
            )}

            {optionsState.status === 'error' && (
              <p className="trip-error" role="alert">
                {optionsState.message}
              </p>
            )}

            {optionsState.status === 'ready' && (
              <>
                <fieldset className="trip-fieldset" aria-describedby="purposes-hint">
                  <legend>מטרות הטיול</legend>
                  <p id="purposes-hint" className="trip-hint">
                    בחרו לפחות מטרה אחת
                  </p>
                  <div className="trip-chips">
                    {optionsState.options.purposes.map((key) => (
                      <button
                        key={key}
                        type="button"
                        className="trip-chip"
                        aria-pressed={purposes.includes(key)}
                        onClick={() => togglePurpose(key)}
                        disabled={submitting}
                      >
                        {purposeLabel(key)}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <fieldset className="trip-fieldset">
                  <legend>
                    תחומי עניין <span className="trip-optional">(לא חובה)</span>
                  </legend>
                  {groupInterests(optionsState.options.interests).map((group) => (
                    <div key={group.key} className="trip-group">
                      <h3 className="trip-group-title" id={`interest-group-${group.key}`}>
                        {group.label}
                      </h3>
                      <div
                        className="trip-chips"
                        role="group"
                        aria-labelledby={`interest-group-${group.key}`}
                      >
                        {group.interests.map((key) => (
                          <button
                            key={key}
                            type="button"
                            className="trip-chip"
                            aria-pressed={interests.includes(key)}
                            onClick={() => toggleInterest(key)}
                            disabled={submitting}
                          >
                            {interestLabel(key)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </fieldset>
              </>
            )}

            <div className="trip-field">
              <label htmlFor="notes">
                הערות <span className="trip-optional">(לא חובה)</span>
              </label>
              <textarea
                id="notes"
                name="notes"
                rows={4}
                maxLength={NOTES_MAX_LENGTH}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={submitting}
                aria-describedby="notes-counter"
              />
              <p id="notes-counter" className="trip-counter">
                {notes.length}/{NOTES_MAX_LENGTH}
              </p>
            </div>

            {error && (
              <p className="trip-error" role="alert">
                {error}
              </p>
            )}

            <div className="trip-actions">
              <button
                type="submit"
                className="btn btn-primary trip-submit"
                disabled={submitting || optionsState.status !== 'ready'}
              >
                {submitting ? 'שומר…' : initialTrip ? 'שמור שינויים' : 'שמור טיול'}
              </button>
              <Link
                to={initialTrip ? `/trips/${initialTrip._id}` : '/'}
                className="btn btn-secondary trip-cancel"
              >
                ביטול
              </Link>
            </div>
          </form>
        </section>
        <TripFormCredit />
      </main>
    </>
  );
}
