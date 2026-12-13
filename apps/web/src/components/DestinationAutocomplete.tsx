import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import {
  type CanonicalDestination,
  type DestinationSuggestion,
  resolveDestination,
  searchDestinations,
} from '../api/destinations';
import { ApiError } from '../api/request';
import { useAuth } from '../auth/useAuth';
import { comboboxKey } from '../utils/autocomplete';
import {
  DESTINATION_DEBOUNCE_MS,
  DESTINATION_TEXTS,
  isSearchUnavailable,
  searchInput,
} from '../utils/destination-form';
import './HotelAutocomplete.css';

type Status = 'idle' | 'loading' | 'ready' | 'error';

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** The picked city (canonical names), or null when the text no longer matches a pick. */
  onPick: (destination: CanonicalDestination | null) => void;
  /** Called with true when the search is unavailable (daily cap, network): free text is allowed. */
  onUnavailable: (unavailable: boolean) => void;
  /** True when `value` already is a picked city (edit form of a canonical trip). */
  initiallyPicked?: boolean;
  disabled?: boolean;
  describedBy?: string;
  /** Optional input placeholder (none by default). */
  placeholder?: string;
};

/**
 * City input with Google city suggestions (ARIA combobox, RTL). The user picks a city from
 * the list; picking loads its canonical Hebrew / English names and coordinates. When the
 * search is unavailable it says so through onUnavailable and the form accepts the text.
 */
export function DestinationAutocomplete({
  id,
  value,
  onChange,
  onPick,
  onUnavailable,
  initiallyPicked = false,
  disabled,
  describedBy,
  placeholder,
}: Props) {
  const { token, logout } = useAuth();
  const listboxId = useId();
  const statusId = useId();

  const [suggestions, setSuggestions] = useState<DestinationSuggestion[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [resolving, setResolving] = useState(false);
  const [hasPick, setHasPick] = useState(initiallyPicked);
  // One token per search session; replaced once a city is resolved.
  const [sessionToken, setSessionToken] = useState(() => crypto.randomUUID());

  const timerRef = useRef<number | undefined>(undefined);
  const searchAbortRef = useRef<AbortController | null>(null);
  const resolveAbortRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      searchAbortRef.current?.abort();
      resolveAbortRef.current?.abort();
    },
    [],
  );

  function cancelSearch() {
    window.clearTimeout(timerRef.current);
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
  }

  /** Unavailable search: free text from now on. Otherwise a message (or logout on 401). */
  function handleError(err: unknown, fallback: string): void {
    if (err instanceof ApiError && err.status === 401) {
      logout();
      return;
    }
    if (isSearchUnavailable(err)) {
      onUnavailable(true);
      setMessage(null);
      setStatus('idle');
      setOpen(false);
      return;
    }
    setMessage(err instanceof ApiError && err.status === 429 ? DESTINATION_TEXTS.busy : fallback);
    setStatus('error');
  }

  function runSearch(input: string) {
    if (!token) return;
    const controller = new AbortController();
    searchAbortRef.current = controller;
    searchDestinations(token, input, sessionToken, controller.signal)
      .then((results) => {
        if (controller.signal.aborted) return;
        onUnavailable(false);
        setSuggestions(results);
        setActiveIndex(-1);
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setSuggestions([]);
        handleError(err, DESTINATION_TEXTS.empty);
      });
  }

  function handleInputChange(text: string) {
    onChange(text);
    if (hasPick) {
      setHasPick(false);
      onPick(null);
    }
    resolveAbortRef.current?.abort();
    setResolving(false);
    cancelSearch();
    setMessage(null);

    const input = searchInput(text);
    if (!input) {
      setSuggestions([]);
      setStatus('idle');
      setOpen(false);
      setActiveIndex(-1);
      return;
    }
    setStatus('loading');
    setOpen(true);
    timerRef.current = window.setTimeout(() => runSearch(input), DESTINATION_DEBOUNCE_MS);
  }

  async function pick(suggestion: DestinationSuggestion) {
    if (!token) return;
    cancelSearch();
    setOpen(false);
    setActiveIndex(-1);
    onChange(suggestion.mainText);
    setResolving(true);
    setMessage(null);

    const controller = new AbortController();
    resolveAbortRef.current = controller;
    try {
      const destination = await resolveDestination(
        token,
        suggestion.placeId,
        sessionToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      onChange(destination.cityHe);
      setHasPick(true);
      onPick(destination);
    } catch (err) {
      if (controller.signal.aborted) return;
      onPick(null);
      handleError(err, DESTINATION_TEXTS.detailsFailed);
    } finally {
      if (!controller.signal.aborted) {
        setResolving(false);
        // The details request ended this session; the next search starts a new one.
        setSessionToken(crypto.randomUUID());
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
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
        aria-describedby={[statusId, describedBy].filter(Boolean).join(' ')}
        autoComplete="off"
        enterKeyHint="search"
        maxLength={100}
        required
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => setOpen(false)}
        onFocus={() => {
          if (suggestions.length > 0 && !hasPick) setOpen(true);
        }}
      />

      <div className="hotel-ac-popup" hidden={!showPopup}>
        <ul
          id={listboxId}
          role="listbox"
          aria-label={DESTINATION_TEXTS.listLabel}
          className="hotel-ac-list"
        >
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
                <span className="hotel-ac-name">{suggestion.mainText}</span>
                {suggestion.secondaryText && (
                  <span className="hotel-ac-address">{suggestion.secondaryText}</span>
                )}
              </li>
            ))}
        </ul>

        {status === 'loading' && <p className="hotel-ac-message">{DESTINATION_TEXTS.searching}</p>}
        {status === 'ready' && suggestions.length === 0 && (
          <p className="hotel-ac-message">{DESTINATION_TEXTS.empty}</p>
        )}
        {status === 'error' && message && (
          <p className="hotel-ac-message hotel-ac-error">{message}</p>
        )}
        {status === 'ready' && suggestions.length > 0 && (
          <p className="hotel-ac-attribution" dir="ltr" translate="no">
            Google Maps
          </p>
        )}
      </div>

      <p id={statusId} className="hotel-ac-status" role="status">
        {resolving && DESTINATION_TEXTS.loadingDetails}
        {!resolving && status === 'error' && !open && (
          <span className="hotel-ac-error">{message}</span>
        )}
        {!resolving && status === 'ready' && open && (
          <span className="hotel-ac-visually-hidden">{suggestions.length} תוצאות</span>
        )}
      </p>
    </div>
  );
}
