import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ApiError } from '../api/request';
import { addCustomPlace, searchPlaces, type Place, type PlaceSearchResult } from '../api/trips';
import { interestLabel, restaurantSubcategoryLabel } from '../i18n/trip-labels';
import { formatDistance, formatRating } from '../utils/format';
import {
  addErrorMessage,
  checkQuery,
  markInBank,
  rowReason,
  SEARCH_TEXTS,
  searchErrorMessage,
  searchStateFor,
  type SearchState,
} from '../utils/place-search';
import { CloseIcon, SearchIcon, SmileIcon, StarIcon } from './icons/Icons';

type RowStatus = { kind: 'adding' } | { kind: 'error'; message: string };

type Props = {
  token: string;
  tripId: string;
  /** A place was added: the bank shows it (and highlights it). */
  onAdded: (place: Place) => void;
  /** "הצג בבנק": scroll to the card and highlight it. */
  onShowInBank: (placeId: string) => void;
  onUnauthorized: () => void;
};

/**
 * "Find a specific place": search by name on submit (Enter or the button, never on every
 * key), up to 5 verified results near the hotel, each with "הוסף לבנק". Escape clears.
 */
export function PlaceSearch({ token, tripId, onAdded, onShowInBank, onUnauthorized }: Props) {
  const inputId = useId();
  const hintId = useId();
  const [text, setText] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const [rows, setRows] = useState<Record<string, RowStatus>>({});
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  function clear() {
    abortRef.current?.abort();
    setState({ status: 'idle' });
    setRows({});
    setHint(null);
    inputRef.current?.focus();
  }

  function submit() {
    const checked = checkQuery(text);
    if (!checked.ok) {
      setHint(checked.message);
      return;
    }
    setHint(null);
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setState({ status: 'loading', q: checked.q });
    setRows({});
    searchPlaces(token, tripId, checked.q, { signal: controller.signal })
      .then(({ results }) => {
        if (!controller.signal.aborted) setState(searchStateFor(checked.q, results));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          onUnauthorized();
          return;
        }
        setState({ status: 'error', message: searchErrorMessage(err) });
      });
  }

  async function add(result: PlaceSearchResult) {
    setRows((current) => ({ ...current, [result.placeId]: { kind: 'adding' } }));
    try {
      const answer = await addCustomPlace(token, tripId, result.placeId);
      setRows((current) => {
        const next = { ...current };
        delete next[result.placeId];
        return next;
      });
      setState((current) => markInBank(current, result.placeId));
      if (answer.status === 'added') onAdded(answer.place);
      else onShowInBank(result.placeId);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onUnauthorized();
        return;
      }
      setRows((current) => ({
        ...current,
        [result.placeId]: { kind: 'error', message: addErrorMessage(err) },
      }));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && state.status !== 'idle') {
      event.preventDefault();
      clear();
    }
  }

  const loading = state.status === 'loading';
  const announce =
    state.status === 'results'
      ? `נמצאו ${state.results.length} מקומות`
      : state.status === 'loading'
        ? SEARCH_TEXTS.searching
        : '';

  return (
    <div className="place-search" onKeyDown={onKeyDown}>
      <form
        className="place-search-form"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <label htmlFor={inputId} className="place-search-label">
          {SEARCH_TEXTS.label}
          <SmileIcon size={16} className="place-search-label-icon" />
        </label>
        <div className="place-search-row">
          <span className="place-search-field">
            <SearchIcon size={17} className="place-search-icon" />
            <input
              ref={inputRef}
              id={inputId}
              type="search"
              dir="auto"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={120}
              placeholder={SEARCH_TEXTS.placeholder}
              value={text}
              aria-describedby={hint ? hintId : undefined}
              aria-invalid={hint ? true : undefined}
              onChange={(event) => {
                setText(event.target.value);
                if (hint) setHint(null);
              }}
            />
            {state.status !== 'idle' && (
              <button
                type="button"
                className="place-search-clear"
                aria-label={SEARCH_TEXTS.clear}
                title={SEARCH_TEXTS.clear}
                onClick={clear}
              >
                <CloseIcon size={15} />
              </button>
            )}
          </span>
          <button type="submit" className="btn btn-primary place-search-submit" disabled={loading}>
            {loading ? SEARCH_TEXTS.searching : SEARCH_TEXTS.button}
          </button>
        </div>
        {hint && (
          <p id={hintId} className="place-search-hint">
            {hint}
          </p>
        )}
      </form>

      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      {state.status === 'empty' && <p className="place-search-message">{SEARCH_TEXTS.noResults}</p>}
      {state.status === 'error' && (
        <p className="place-search-message place-search-error" role="alert">
          {state.message}
        </p>
      )}

      {state.status === 'results' && (
        <ul className="place-search-results" aria-label="תוצאות החיפוש">
          {state.results.map((result) => {
            const reason = rowReason(result);
            const row = rows[result.placeId];
            return (
              <li
                key={result.placeId}
                className={`place-search-result${reason ? ' is-disabled' : ''}`}
              >
                <div className="place-search-info">
                  <span className="place-search-name" dir="auto">
                    {result.name}
                  </span>
                  <span className="place-search-meta">
                    {result.category ? interestLabel(result.category) : 'מקום'}
                    {result.subcategory && ` · ${restaurantSubcategoryLabel(result.subcategory)}`}
                    {' · '}
                    {formatDistance(result.distanceMeters)} מהמלון
                    {result.rating !== undefined && (
                      <>
                        {' · '}
                        <StarIcon size={12} fill="currentColor" className="place-search-star" />
                        <span className="sr-only">דירוג</span> {formatRating(result.rating)}
                      </>
                    )}
                  </span>
                  {row?.kind === 'error' && (
                    <span className="place-search-row-error" role="alert">
                      {row.message}
                    </span>
                  )}
                </div>
                <div className="place-search-action">
                  {reason ? (
                    <span className="place-search-reason">{reason}</span>
                  ) : result.inBank ? (
                    <>
                      <span className="place-search-in-bank">{SEARCH_TEXTS.inBank}</span>
                      <button
                        type="button"
                        className="bank-chip"
                        onClick={() => onShowInBank(result.placeId)}
                      >
                        {SEARCH_TEXTS.showInBank}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary place-search-add"
                      disabled={row?.kind === 'adding'}
                      onClick={() => void add(result)}
                    >
                      {row?.kind === 'adding' ? SEARCH_TEXTS.adding : SEARCH_TEXTS.add}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {state.status === 'results' && (
        <p className="place-search-attribution" dir="ltr" translate="no">
          Google Maps
        </p>
      )}
    </div>
  );
}
