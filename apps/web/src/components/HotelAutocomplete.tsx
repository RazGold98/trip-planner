import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { getHotelDetails, type LatLng, searchHotels, type HotelSuggestion } from '../api/hotels';
import { ApiError } from '../api/request';
import { useAuth } from '../auth/useAuth';
import { comboboxKey } from '../utils/autocomplete';
import { formatErrorMessage } from '../utils/errors';
import './HotelAutocomplete.css';

const MIN_CHARS = 3;
const DEBOUNCE_MS = 300;

/** The hotel the user picked: name and address as shown in the suggestion, plus coordinates. */
export type SelectedHotel = {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
};

type Status = 'idle' | 'loading' | 'ready' | 'error';

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The picked hotel, or null when the text no longer matches a picked hotel. */
  onSelect: (hotel: SelectedHotel | null) => void;
  required?: boolean;
  disabled?: boolean;
  /** True when `value` already is a picked hotel (edit form), so editing it calls onSelect(null). */
  initiallySelected?: boolean;
  /** The destination center: suggestions only around it. Null: from anywhere (no coordinates). */
  near?: LatLng | null;
  placeholder?: string;
  /**
   * True while a picked hotel's details load (its place id and coordinates are not known
   * yet). Back to false when they arrive, fail, the text changes, or the field goes away.
   */
  onDetailsLoadingChange?: (loading: boolean) => void;
};

/**
 * Hotel name input with Google hotel suggestions (ARIA combobox pattern).
 * Typing without picking a suggestion is fine: the text is used as a free hotel name.
 */
export function HotelAutocomplete({
  id,
  value,
  onChange,
  onSelect,
  required,
  disabled,
  initiallySelected = false,
  near = null,
  placeholder,
  onDetailsLoadingChange,
}: Props) {
  const { token, logout } = useAuth();
  const listboxId = useId();
  const statusId = useId();

  const [suggestions, setSuggestions] = useState<HotelSuggestion[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [hasSelection, setHasSelection] = useState(initiallySelected);

  // One token per autocomplete session; replaced after the user picks a hotel.
  const [sessionToken, setSessionToken] = useState(() => crypto.randomUUID());

  const timerRef = useRef<number | undefined>(undefined);
  const searchAbortRef = useRef<AbortController | null>(null);
  const detailsAbortRef = useRef<AbortController | null>(null);

  // Cancel timers and requests when the component goes away.
  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      searchAbortRef.current?.abort();
      detailsAbortRef.current?.abort();
    },
    [],
  );

  // Report the details loading (the latest callback, read in effects only).
  const detailsLoadingRef = useRef(onDetailsLoadingChange);
  useEffect(() => {
    detailsLoadingRef.current = onDetailsLoadingChange;
  });
  useEffect(() => {
    detailsLoadingRef.current?.(loadingDetails);
  }, [loadingDetails]);
  // Gone mid-load (e.g. another step): its request is aborted, so nothing is loading.
  useEffect(() => () => detailsLoadingRef.current?.(false), []);

  function cancelSearch() {
    window.clearTimeout(timerRef.current);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
  }

  function handleError(err: unknown, fallback: string) {
    if (err instanceof ApiError && err.status === 401) {
      logout();
      return;
    }
    setErrorMessage(formatErrorMessage(err, fallback));
    setStatus('error');
  }

  function runSearch(input: string) {
    if (!token) return;
    const controller = new AbortController();
    searchAbortRef.current = controller;

    searchHotels(token, input, sessionToken, controller.signal, near)
      .then((results) => {
        if (controller.signal.aborted) return;
        setSuggestions(results);
        setActiveIndex(-1);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setSuggestions([]);
        handleError(err, 'החיפוש נכשל');
      });
  }

  function handleInputChange(text: string) {
    onChange(text);
    if (hasSelection) {
      setHasSelection(false);
      onSelect(null);
    }
    detailsAbortRef.current?.abort();
    setLoadingDetails(false);
    cancelSearch();
    setErrorMessage(null);

    const input = text.trim();
    if (input.length < MIN_CHARS) {
      setSuggestions([]);
      setStatus('idle');
      setOpen(false);
      setActiveIndex(-1);
      return;
    }

    setStatus('loading');
    setOpen(true);
    timerRef.current = window.setTimeout(() => runSearch(input), DEBOUNCE_MS);
  }

  async function pick(suggestion: HotelSuggestion) {
    if (!token) return;
    cancelSearch();
    setOpen(false);
    setActiveIndex(-1);
    onChange(suggestion.name);
    setLoadingDetails(true);
    setErrorMessage(null);

    const controller = new AbortController();
    detailsAbortRef.current = controller;
    try {
      const details = await getHotelDetails(
        token,
        suggestion.placeId,
        sessionToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setHasSelection(true);
      onSelect({
        placeId: details.placeId,
        name: suggestion.name,
        address: suggestion.address,
        lat: details.lat,
        lng: details.lng,
      });
    } catch (err) {
      if (controller.signal.aborted) return;
      onSelect(null);
      handleError(err, 'לא הצלחנו לטעון את פרטי המלון. אפשר להמשיך עם השם שהוקלד.');
    } finally {
      if (!controller.signal.aborted) {
        setLoadingDetails(false);
        // The details request ended this session; the next search starts a new one.
        setSessionToken(crypto.randomUUID());
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Arrows move, Enter picks the highlighted hotel instead of submitting, Escape closes.
    const next = comboboxKey(event.key, { count: suggestions.length, activeIndex, open });
    if (!next.handled) return;
    event.preventDefault();
    setOpen(next.open);
    setActiveIndex(next.activeIndex);
    if (next.pick !== undefined) void pick(suggestions[next.pick]);
  }

  const showPopup = open && status !== 'idle';
  const activeOptionId = activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined;

  return (
    <div className="hotel-ac">
      <input
        id={id}
        name={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showPopup}
        aria-controls={listboxId}
        aria-activedescendant={showPopup ? activeOptionId : undefined}
        aria-describedby={statusId}
        autoComplete="off"
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => setOpen(false)}
        onFocus={() => {
          if (suggestions.length > 0 && !hasSelection) setOpen(true);
        }}
      />

      <div className="hotel-ac-popup" hidden={!showPopup}>
        <ul id={listboxId} role="listbox" aria-label="מלונות מוצעים" className="hotel-ac-list">
          {status === 'ready' &&
            suggestions.map((suggestion, index) => (
              <li
                key={suggestion.placeId}
                id={`${listboxId}-option-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                className="hotel-ac-option"
                // Keep focus in the input so blur does not close the list before the click.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => void pick(suggestion)}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <span className="hotel-ac-name">{suggestion.name}</span>
                {suggestion.address && (
                  <span className="hotel-ac-address">{suggestion.address}</span>
                )}
              </li>
            ))}
        </ul>

        {status === 'loading' && <p className="hotel-ac-message">מחפש…</p>}
        {status === 'ready' && suggestions.length === 0 && (
          <p className="hotel-ac-message">אין תוצאות</p>
        )}
        {status === 'error' && errorMessage && (
          <p className="hotel-ac-message hotel-ac-error">{errorMessage}</p>
        )}

        {status === 'ready' && (
          <p className="hotel-ac-attribution" dir="ltr" translate="no">
            Google Maps
          </p>
        )}
      </div>

      <p id={statusId} className="hotel-ac-status" role="status">
        {loadingDetails && 'טוען פרטי מלון…'}
        {!loadingDetails && status === 'error' && !open && (
          <span className="hotel-ac-error">{errorMessage}</span>
        )}
        {!loadingDetails && status === 'ready' && open && (
          <span className="hotel-ac-visually-hidden">{suggestions.length} תוצאות</span>
        )}
      </p>
    </div>
  );
}
