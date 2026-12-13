import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ApiError } from '../api/request';
import { getTripPlaces, removeCustomPlace, type Place } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import {
  interestGroups,
  interestLabel,
  RESTAURANT_SUBCATEGORY_ORDER,
  restaurantSubcategoryLabel,
} from '../i18n/trip-labels';
import { formatDistance, formatRating, formatRatingCount } from '../utils/format';
import { filterPlaces, mapsUrl } from '../utils/places';
import {
  BANK_FILTER_TEXTS,
  countBy,
  filterByRating,
  isBankSort,
  isMinRating,
  MIN_RATING_OPTIONS,
  passesMinRating,
  SORT_OPTIONS,
  sortPlaces,
  type BankSort,
  type MinRating,
} from '../utils/bank-filters';
import { CategoryDot } from './CategoryDot';
import { DraggablePlace } from './schedule/DraggablePlace';
import { ScheduleButton, ScheduledBadge } from './schedule/ScheduleButton';
import { TargetDayPill } from './trip/TargetDayPill';
import { useSchedule } from './schedule/schedule-context';
import { reportDayMapArea } from './daymap/day-map-store';
import { BADGE_TOOLTIPS } from '../i18n/badge-tooltips';
import { BadgeTooltip } from './BadgeTooltip';
import { PlaceDetailsDialog } from './PlaceDetailsDialog';
import {
  CheckBadgeIcon,
  ChevronLeftIcon,
  CloseIcon,
  HelpCircleIcon,
  MapPinIcon,
  StarIcon,
} from './icons/Icons';
import { hiddenPlacesText } from '../utils/hidden-places';
import { SEARCH_TEXTS, shownToReveal, withAddedPlace, withoutPlace } from '../utils/place-search';
import { PlaceSearch } from './PlaceSearch';
import { CategoryIcon } from './CategoryIcon';
import './AttractionsBank.css';

const RADIUS_OPTIONS_KM = [1, 2, 3, 5, 10] as const;
const DEFAULT_RADIUS_KM = 3;
/** The API merges several Google searches; it returns at most 200 places. */
const PLACES_LIMIT = 200;
/** Cards shown at first, and added by each "הצג עוד". */
const PAGE_SIZE = 24;
const ALL = 'all';
const RESTAURANTS = 'restaurants';
/** How long a card stays highlighted after "הצג בבנק" or adding it. */
const HIGHLIGHT_MS = 2500;

/** The id of a card's open button (place ids are letters, digits, _ and - only). */
const cardButtonId = (placeId: string) => `bank-card-${placeId}`;

/** The extra cuisine searches: loaded once per radius, when "מסעדות" is first opened. */
type CuisineStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** Adds places not yet in the list (by id), sorted by distance. */
function mergePlaces(current: readonly Place[], extra: readonly Place[]): Place[] {
  const ids = new Set(current.map((place) => place.id));
  return [...current, ...extra.filter((place) => !ids.has(place.id))].sort(
    (a, b) => a.distanceMeters - b.distanceMeters,
  );
}

type PlacesState =
  | { status: 'loading' }
  /** hidden: how many places the server left out because they failed verification. */
  | { status: 'ready'; places: Place[]; hidden: number; origin?: { lat: number; lng: number } }
  | { status: 'error'; message: string };

/** Interest order from the form groups; categories we don't know go last. */
const CATEGORY_ORDER = interestGroups.flatMap((group) => group.interests);

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 400) return 'לטיול הזה אין עדיין קואורדינטות';
  // 503: a daily cap or Google is not available: temporary.
  if (err instanceof ApiError && err.status === 503)
    return 'השירות עמוס כרגע, נסו שוב בעוד כמה שעות';
  return 'משהו השתבש, נסה שוב';
}

type Props = {
  token: string;
  tripId: string;
  /** 'tab': the phone's "גלה" tab (its title, the target day, a compact list). */
  variant?: 'card' | 'tab';
};

/** Places near the trip's hotel, with a radius select and client-side category chips. */
export function AttractionsBank({ token, tripId, variant = 'card' }: Props) {
  const isTab = variant === 'tab';
  const { logout } = useAuth();
  const radiusId = useId();
  const minRatingId = useId();
  const sortId = useId();
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_RADIUS_KM);
  const [category, setCategory] = useState<string>(ALL);
  const [subcategory, setSubcategory] = useState<string>(ALL);
  const [shown, setShown] = useState(PAGE_SIZE);
  /** The place whose details window is open (details load only when a card is opened). */
  const [openPlace, setOpenPlace] = useState<Place | null>(null);
  /** Client-side only, over the loaded places (no request); reset with the trip (keyed). */
  const [minRating, setMinRating] = useState<MinRating>(ALL);
  const [sort, setSort] = useState<BankSort>('default');
  const [state, setState] = useState<PlacesState>({ status: 'loading' });
  const [cuisineStatus, setCuisineStatus] = useState<CuisineStatus>('idle');
  const cuisineAbortRef = useRef<AbortController | null>(null);
  /** The card to bring into view and highlight (after adding, or "הצג בבנק"). */
  const [highlightId, setHighlightId] = useState<string | null>(null);
  /** The custom card whose "להסיר מהבנק?" question is open. */
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Stop a cuisine request when the bank goes away.
  useEffect(() => () => cuisineAbortRef.current?.abort(), []);

  /** Fetches the cuisine searches for the current radius and merges them into the list. */
  function loadCuisines() {
    cuisineAbortRef.current?.abort();
    const controller = new AbortController();
    cuisineAbortRef.current = controller;
    setCuisineStatus('loading');

    getTripPlaces(
      token,
      tripId,
      { radiusMeters: radiusKm * 1000, limit: PLACES_LIMIT, cuisines: true },
      { signal: controller.signal },
    )
      .then((extra) => {
        if (controller.signal.aborted) return;
        setState((current) =>
          current.status === 'ready'
            ? {
                ...current,
                places: mergePlaces(current.places, extra.places),
                hidden: current.hidden + extra.filteredOut.total,
              }
            : current,
        );
        setCuisineStatus('loaded');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setCuisineStatus('error');
      });
  }

  useEffect(() => {
    const controller = new AbortController();

    getTripPlaces(
      token,
      tripId,
      { radiusMeters: radiusKm * 1000, limit: PLACES_LIMIT },
      { signal: controller.signal },
    )
      .then(({ places, filteredOut, origin }) => {
        // Only the latest request may update the state.
        if (!controller.signal.aborted) {
          setState({ status: 'ready', places, hidden: filteredOut.total, origin });
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setState({ status: 'error', message: errorMessage(err) });
      });

    return () => controller.abort();
  }, [token, tripId, radiusKm, logout]);

  const places = useMemo(() => (state.status === 'ready' ? state.places : []), [state]);

  // The schedule uses the loaded places for its names (no extra request for them).
  const { reportBankPlaces } = useSchedule();
  useEffect(() => {
    if (state.status === 'ready') reportBankPlaces(state.places);
    else if (state.status === 'error') reportBankPlaces(null);
  }, [state, reportBankPlaces]);

  // The day map shows the hotel and this radius (the hotel stays while a new radius loads).
  const origin = state.status === 'ready' ? state.origin : undefined;
  useEffect(() => {
    if (origin) reportDayMapArea({ tripId, hotel: origin, radiusKm });
  }, [tripId, origin, radiusKm]);

  // The rating filter is offered only when the server sent ratings.
  const hasRatings = places.some((place) => place.rating !== undefined);
  const activeMinRating: MinRating = hasRatings ? minRating : ALL;
  const rated = useMemo(() => filterByRating(places, activeMinRating), [places, activeMinRating]);

  // Chips come from all loaded places; their counts follow the rating filter.
  const categories = useMemo(
    () => countBy(places, (place) => place.category, CATEGORY_ORDER, rated),
    [places, rated],
  );
  const subcategories = useMemo(() => {
    const isRestaurant = (place: Place) => place.category === RESTAURANTS;
    return countBy(
      places.filter(isRestaurant),
      (place) => place.subcategory,
      RESTAURANT_SUBCATEGORY_ORDER,
      rated.filter(isRestaurant),
    );
  }, [places, rated]);

  // A picked chip that has no places at the new radius falls back to "all".
  const activeCategory =
    category === ALL || categories.some(([key]) => key === category) ? category : ALL;
  // The cuisine row shows while restaurants is picked (also while its cuisines load).
  const showSubcategories = activeCategory === RESTAURANTS;
  const activeSubcategory =
    showSubcategories && subcategories.some(([key]) => key === subcategory) ? subcategory : ALL;
  const filtered = filterPlaces(
    rated,
    activeCategory,
    activeCategory === RESTAURANTS ? activeSubcategory : undefined,
  );
  const activeSort: BankSort = !hasRatings && sort === 'rating' ? 'default' : sort;
  const visible = sortPlaces(filtered, activeSort);
  const restaurantCount = categories.find(([key]) => key === RESTAURANTS)?.[1] ?? 0;
  const showsGoogleContent = places.some((place) => place.source === 'google');

  // Bring the highlighted card into view and focus it, then let the highlight fade.
  useEffect(() => {
    if (!highlightId) return;
    const button = document.getElementById(cardButtonId(highlightId));
    if (button) {
      button.scrollIntoView({ block: 'center', behavior: 'smooth' });
      button.focus({ preventScroll: true });
    }
    const timer = window.setTimeout(() => setHighlightId(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightId]);

  /**
   * Shows the card of `placeId`: all categories, enough pages, then highlight. A place the
   * rating filter hides (e.g. a new place with no rating) clears the filter first.
   */
  function reveal(placeId: string, list: readonly Place[]) {
    setCategory(ALL);
    setSubcategory(ALL);
    const target = list.find((place) => place.id === placeId);
    const min = target && !passesMinRating(target, activeMinRating) ? ALL : activeMinRating;
    if (min !== activeMinRating) setMinRating(ALL);
    const ordered = sortPlaces(filterByRating(list, min), activeSort);
    const index = ordered.findIndex((place) => place.id === placeId);
    if (index >= 0) setShown((current) => shownToReveal(index, current, PAGE_SIZE));
    setHighlightId(placeId);
  }

  function handleAdded(place: Place) {
    const list = withAddedPlace(places, place);
    setState((current) =>
      current.status === 'ready'
        ? { ...current, places: withAddedPlace(current.places, place) }
        : current,
    );
    setNotice(null);
    reveal(place.id, list);
  }

  async function handleRemove(place: Place) {
    setRemoving(place.id);
    try {
      const { usedInSchedule } = await removeCustomPlace(token, tripId, place.id);
      setState((current) =>
        current.status === 'ready'
          ? { ...current, places: withoutPlace(current.places, place.id) }
          : current,
      );
      setNotice(usedInSchedule ? SEARCH_TEXTS.removedButScheduled : null);
      setConfirmRemove(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        logout();
        return;
      }
      setNotice(SEARCH_TEXTS.removeFailed);
    } finally {
      setRemoving(null);
    }
  }

  function handleRadiusChange(value: string) {
    setRadiusKm(Number(value));
    setState({ status: 'loading' });
    setShown(PAGE_SIZE);
    // Cuisines loaded for the old radius are gone with the old list.
    cuisineAbortRef.current?.abort();
    setCuisineStatus('idle');
  }

  function selectCategory(key: string) {
    // First time restaurants opens (for this radius): load the cuisine searches.
    if (key === RESTAURANTS && cuisineStatus === 'idle') loadCuisines();
    setCategory(key);
    // Another main chip hides the cuisine row, so its choice is reset.
    setSubcategory(ALL);
    setShown(PAGE_SIZE);
  }

  function selectSubcategory(key: string) {
    setSubcategory(key);
    setShown(PAGE_SIZE);
  }

  return (
    <section className={isTab ? 'bank is-tab' : 'card bank'} aria-labelledby="bank-title">
      <div className="bank-header">
        <h2 id="bank-title" className="bank-title" tabIndex={-1}>
          {isTab ? 'גלה' : 'בנק אטרקציות'}
        </h2>
        {isTab && <TargetDayPill />}
        <div className="bank-controls">
          <div className="bank-radius">
            <label htmlFor={radiusId}>רדיוס מהמלון</label>
            <select
              id={radiusId}
              value={radiusKm}
              onChange={(e) => handleRadiusChange(e.target.value)}
            >
              {RADIUS_OPTIONS_KM.map((km) => (
                <option key={km} value={km}>
                  {km} ק"מ
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {state.status === 'ready' && (
        <PlaceSearch
          token={token}
          tripId={tripId}
          onAdded={handleAdded}
          onShowInBank={(placeId) => reveal(placeId, places)}
          onUnauthorized={logout}
        />
      )}

      {notice && (
        <p className="bank-notice" role="status">
          {notice}
        </p>
      )}

      {state.status === 'ready' && (showsGoogleContent || hiddenPlacesText(state.hidden)) && (
        <p className="bank-verified">
          {showsGoogleContent && (
            <BadgeTooltip className="bank-verified-note" text={BADGE_TOOLTIPS.verified}>
              <CheckBadgeIcon size={15} />
              כל המקומות כאן מאומתים מול Google Maps
            </BadgeTooltip>
          )}
          {hiddenPlacesText(state.hidden) && (
            <BadgeTooltip className="bank-verified-note" text={BADGE_TOOLTIPS.hiddenPlaces}>
              <HelpCircleIcon size={15} />
              {hiddenPlacesText(state.hidden)}
            </BadgeTooltip>
          )}
        </p>
      )}

      {state.status === 'ready' && places.length > 0 && (
        <div className="bank-filters" role="group" aria-label="סינון ומיון">
          {hasRatings && (
            <div className="bank-filter">
              <span className="bank-filter-label">
                <label htmlFor={minRatingId}>{BANK_FILTER_TEXTS.minRating}</label>
                <BadgeTooltip
                  className="bank-filter-help"
                  text={BANK_FILTER_TEXTS.minRatingTooltip}
                >
                  <HelpCircleIcon size={14} />
                  <span className="sr-only">הסבר על דירוג מינימלי</span>
                </BadgeTooltip>
              </span>
              <select
                id={minRatingId}
                value={activeMinRating}
                onChange={(e) => {
                  if (isMinRating(e.target.value)) setMinRating(e.target.value);
                  setShown(PAGE_SIZE);
                }}
              >
                {MIN_RATING_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="bank-filter">
            <span className="bank-filter-label">
              <label htmlFor={sortId}>{BANK_FILTER_TEXTS.sort}</label>
            </span>
            <select
              id={sortId}
              value={activeSort}
              onChange={(e) => {
                if (isBankSort(e.target.value)) setSort(e.target.value);
                setShown(PAGE_SIZE);
              }}
            >
              {SORT_OPTIONS.filter((option) => hasRatings || option.value !== 'rating').map(
                (option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ),
              )}
            </select>
          </div>
        </div>
      )}

      {state.status === 'ready' && places.length > 0 && (
        <div className="bank-chips" role="group" aria-label="סינון לפי קטגוריה">
          <button
            type="button"
            className="bank-chip"
            aria-pressed={activeCategory === ALL}
            onClick={() => selectCategory(ALL)}
          >
            הכול <span className="bank-chip-count">{rated.length}</span>
          </button>
          {categories.map(([key, count]) => (
            <button
              key={key}
              type="button"
              className="bank-chip"
              aria-pressed={activeCategory === key}
              onClick={() => selectCategory(key)}
            >
              {interestLabel(key)} <span className="bank-chip-count">{count}</span>
            </button>
          ))}
        </div>
      )}

      {state.status === 'ready' && showSubcategories && (
        <div
          className="bank-chips bank-subchips"
          role="group"
          aria-label="סינון מסעדות לפי סוג מטבח"
        >
          <button
            type="button"
            className="bank-chip bank-subchip"
            aria-pressed={activeSubcategory === ALL}
            onClick={() => selectSubcategory(ALL)}
          >
            כל המסעדות <span className="bank-chip-count">{restaurantCount}</span>
          </button>
          {subcategories.map(([key, count]) => (
            <button
              key={key}
              type="button"
              className="bank-chip bank-subchip"
              aria-pressed={activeSubcategory === key}
              onClick={() => selectSubcategory(key)}
            >
              {restaurantSubcategoryLabel(key)} <span className="bank-chip-count">{count}</span>
            </button>
          ))}
          {cuisineStatus === 'loading' && (
            <span className="bank-subchips-status" role="status">
              טוען סוגי מטבח…
            </span>
          )}
          {cuisineStatus === 'error' && (
            <button type="button" className="bank-chip bank-subchip" onClick={loadCuisines}>
              טעינת סוגי המטבח נכשלה, נסה שוב
            </button>
          )}
        </div>
      )}

      <div className="bank-results" aria-live="polite" aria-busy={state.status === 'loading'}>
        {state.status === 'loading' && (
          <div role="status">
            <span className="sr-only">טוען מקומות…</span>
            <ul className="bank-list" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <li key={i} className="bank-place bank-place-skeleton">
                  <span className="skeleton skeleton-title" />
                  <span className="skeleton skeleton-line" style={{ width: '55%' }} />
                  <span className="skeleton skeleton-line" style={{ width: '80%' }} />
                  <span className="bank-place-footer">
                    <span className="skeleton bank-skeleton-pill" />
                    <span className="skeleton bank-skeleton-round" />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {state.status === 'error' && <p className="bank-error">{state.message}</p>}

        {state.status === 'ready' && places.length === 0 && (
          <p className="bank-empty">לא נמצאו מקומות ברדיוס הזה</p>
        )}

        {state.status === 'ready' && places.length > 0 && visible.length === 0 && (
          <p className="bank-empty">{BANK_FILTER_TEXTS.noneMatch}</p>
        )}

        {state.status === 'ready' && visible.length > 0 && (
          <ul className="bank-list">
            {visible.slice(0, shown).map((place, index) => (
              <DraggablePlace
                key={place.id}
                place={place}
                className={`bank-place animate-in${place.custom ? ' is-custom' : ''}${
                  highlightId === place.id ? ' is-highlighted' : ''
                }`}
                // Stagger only the newest page of cards.
                style={{ '--i': index % PAGE_SIZE } as CSSProperties}
              >
                <span className="bank-place-tile" aria-hidden="true">
                  <CategoryIcon category={place.category} size={20} />
                </span>
                <h3 className="bank-place-name">
                  {/* Covers the whole card (::after): a click anywhere, or Enter / Space. */}
                  <button
                    type="button"
                    id={cardButtonId(place.id)}
                    className="bank-place-open"
                    aria-haspopup="dialog"
                    onClick={() => setOpenPlace(place)}
                  >
                    {place.name}
                  </button>
                </h3>
                {place.custom && (
                  <button
                    type="button"
                    className="bank-place-remove"
                    aria-label={`${SEARCH_TEXTS.remove}: ${place.name}`}
                    title={SEARCH_TEXTS.remove}
                    aria-expanded={confirmRemove === place.id}
                    onClick={() =>
                      setConfirmRemove((current) => (current === place.id ? null : place.id))
                    }
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
                {place.custom && (
                  <BadgeTooltip className="bank-custom" text={SEARCH_TEXTS.customTagTooltip}>
                    {SEARCH_TEXTS.customTag}
                  </BadgeTooltip>
                )}
                {confirmRemove === place.id && (
                  <div
                    className="bank-remove-confirm"
                    role="group"
                    aria-label={SEARCH_TEXTS.removeConfirm}
                  >
                    <span>{SEARCH_TEXTS.removeConfirm}</span>
                    <button
                      type="button"
                      className="bank-chip"
                      disabled={removing === place.id}
                      onClick={() => void handleRemove(place)}
                    >
                      {SEARCH_TEXTS.removeYes}
                    </button>
                    <button
                      type="button"
                      className="bank-chip"
                      onClick={() => setConfirmRemove(null)}
                    >
                      {SEARCH_TEXTS.removeNo}
                    </button>
                  </div>
                )}
                {place.personalized && (
                  <BadgeTooltip className="bank-personalized" text={BADGE_TOOLTIPS.personalized}>
                    מותאם לטיול שלך
                  </BadgeTooltip>
                )}
                <p className="bank-place-meta">
                  <CategoryDot category={place.category} />
                  <span className="bank-place-category">
                    {interestLabel(place.category)}
                    {place.subcategory && ` · ${restaurantSubcategoryLabel(place.subcategory)}`}
                  </span>
                  {!place.nameUnavailable && (
                    <>
                      <span aria-hidden="true" className="bank-place-sep">
                        ·
                      </span>
                      <span className="bank-place-distance">
                        {formatDistance(place.distanceMeters)}
                      </span>
                    </>
                  )}
                </p>
                {place.rating !== undefined && (
                  <p className="bank-place-rating">
                    <StarIcon size={14} fill="currentColor" className="bank-place-star" />
                    <span className="sr-only">דירוג</span>
                    <span className="bank-place-rating-value">{formatRating(place.rating)}</span>
                    {place.userRatingCount !== undefined && (
                      <span className="bank-place-rating-count">
                        ({formatRatingCount(place.userRatingCount)})
                      </span>
                    )}
                  </p>
                )}
                {place.address && (
                  <p className="bank-place-address" title={place.address} dir="auto">
                    {place.address}
                  </p>
                )}
                <div className="bank-place-footer">
                  <div className="bank-place-actions">
                    <ScheduleButton place={place} compact />
                    <ScheduledBadge placeId={place.id} />
                  </div>
                  <span className="bank-place-end">
                    <a
                      className="bank-place-map"
                      href={mapsUrl(place)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="פתח במפה"
                      title="פתח במפה"
                    >
                      <MapPinIcon size={17} />
                    </a>
                    <span className="bank-place-more" aria-hidden="true">
                      פרטים
                      <ChevronLeftIcon size={14} />
                    </span>
                  </span>
                </div>
              </DraggablePlace>
            ))}
          </ul>
        )}

        {state.status === 'ready' && visible.length > shown && (
          <div className="bank-more">
            <p className="bank-muted">
              מוצגים {shown} מתוך {visible.length}
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShown((current) => current + PAGE_SIZE)}
            >
              הצג עוד
            </button>
          </div>
        )}

        {state.status === 'ready' && showsGoogleContent && (
          <p className="bank-attribution" dir="ltr" translate="no">
            Google Maps
          </p>
        )}
      </div>
      {openPlace && (
        <PlaceDetailsDialog
          tripId={tripId}
          place={openPlace}
          mapUrl={mapsUrl(openPlace)}
          onClose={() => setOpenPlace(null)}
        />
      )}
    </section>
  );
}
