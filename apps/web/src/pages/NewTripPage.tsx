import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/request';
import { createTrip, getTripOptions, type CreateTripBody, type TripOptions } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { AppHeader } from '../components/AppHeader';
import { HotelAutocomplete, type SelectedHotel } from '../components/HotelAutocomplete';
import { groupInterests, interestLabel, purposeLabel } from '../i18n/trip-labels';
import { formatErrorMessage } from '../utils/errors';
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

export function NewTripPage() {
  const { token, logout } = useAuth();
  const navigate = useNavigate();

  const [optionsState, setOptionsState] = useState<OptionsState>({ status: 'loading' });

  const [destinationCity, setDestinationCity] = useState('');
  const [destinationCountry, setDestinationCountry] = useState('');
  const [hotelName, setHotelName] = useState('');
  const [hotelAddress, setHotelAddress] = useState('');
  // The hotel picked from the suggestions (null for a typed hotel name).
  // Its placeId, lat and lng are for the request body: googlePlaceId, lat, lng.
  const [selectedHotel, setSelectedHotel] = useState<SelectedHotel | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [purposes, setPurposes] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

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

    if (endDate < startDate) {
      setError('תאריך הסיום לא יכול להיות לפני תאריך ההתחלה');
      return;
    }
    if (purposes.length === 0) {
      setError('יש לבחור לפחות מטרה אחת');
      return;
    }

    const body: CreateTripBody = {
      destinationCity: destinationCity.trim(),
      destinationCountry: destinationCountry.trim(),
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
    if (selectedHotel) {
      body.googlePlaceId = selectedHotel.placeId;
      body.lat = selectedHotel.lat;
      body.lng = selectedHotel.lng;
    }

    setSubmitting(true);
    try {
      const trip = await createTrip(token, body);
      navigate(`/trips/${trip._id}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setError(formatErrorMessage(err, 'שמירת הטיול נכשלה'));
      setSubmitting(false);
    }
  }

  function handleHotelSelect(hotel: SelectedHotel | null) {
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
      <main className="page trip-form-page">
        <section className="card trip-form-card" dir="rtl" aria-labelledby="trip-form-title">
          <h1 id="trip-form-title" className="trip-form-title">
            תכנון טיול
          </h1>

          <form className="trip-form" onSubmit={handleSubmit}>
            <div className="trip-field">
              <label htmlFor="destinationCity">עיר יעד</label>
              <input
                id="destinationCity"
                name="destinationCity"
                type="text"
                required
                value={destinationCity}
                onChange={(e) => setDestinationCity(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="trip-field">
              <label htmlFor="destinationCountry">מדינה</label>
              <input
                id="destinationCountry"
                name="destinationCountry"
                type="text"
                required
                value={destinationCountry}
                onChange={(e) => setDestinationCountry(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="trip-field">
              <label htmlFor="hotelName">שם המלון</label>
              <HotelAutocomplete
                id="hotelName"
                required
                value={hotelName}
                onChange={setHotelName}
                onSelect={handleHotelSelect}
                disabled={submitting}
              />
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

            {optionsState.status === 'loading' && (
              <p className="trip-muted" role="status">
                טוען אפשרויות…
              </p>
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
                {submitting ? 'שומר…' : 'שמור טיול'}
              </button>
              <Link to="/" className="btn btn-secondary trip-cancel">
                ביטול
              </Link>
            </div>
          </form>
        </section>
      </main>
    </>
  );
}
