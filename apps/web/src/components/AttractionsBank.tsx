import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ApiError } from '../api/request';
import {
  getPlaceDescriptions,
  getTripPlaces,
  type Place,
  type PlaceDescription,
} from '../api/trips';
import { chunk, DESCRIPTIONS_PER_REQUEST, idsNeedingDescription } from '../utils/descriptions';
import { useAuth } from '../auth/useAuth';
import {
  interestGroups,
  interestLabel,
  RESTAURANT_SUBCATEGORY_ORDER,
  restaurantSubcategoryLabel,
} from '../i18n/trip-labels';
import { formatDistance, formatRating, formatRatingCount } from '../utils/format';
import { filterPlaces } from '../utils/places';
import { BADGE_TOOLTIPS } from '../i18n/badge-tooltips';
import { BadgeTooltip } from './BadgeTooltip';
import {
  CheckBadgeIcon,
  ExternalLinkIcon,
  HelpCircleIcon,
  SparkleIcon,
  StarIcon,
} from './icons/Icons';
import { hiddenPlacesText } from '../utils/hidden-places';
import './AttractionsBank.css';

const RADIUS_OPTIONS_KM = [1, 2, 3, 5, 10] as const;
const DEFAULT_RADIUS_KM = 3;
/** The API merges several Google searches; it returns at most 200 places. */
const PLACES_LIMIT = 200;
/** Cards shown at first, and added by each "הצג עוד". */
const PAGE_SIZE = 24;
const ALL = 'all';
const RESTAURANTS = 'restaurants';

/** The extra cuisine searches: loaded once per radius, when "מסעדות" is first opened. */
type CuisineStatus = 'idle' | 'loading' | 'loaded' | 'error';

/** Adds places not yet in the list (by id), sorted by distance. */
function mergePlaces(current: readonly Place[], extra: readonly Place[]): Place[] {
  const ids = new Set(current.map((place) => place.id));
  return [...current, ...extra.filter((place) => !ids.has(place.id))].sort(
    (a, b) => a.distanceMeters - b.distanceMeters,
  );
}

/** Best rated first; places without a rating last; then more ratings, then nearer. */
function byRating(a: Place, b: Place): number {
  const ratingDiff = (b.rating ?? -1) - (a.rating ?? -1);
  if (ratingDiff !== 0) return ratingDiff;
  const countDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0);
  if (countDiff !== 0) return countDiff;
  return a.distanceMeters - b.distanceMeters;
}

type PlacesState =
  | { status: 'loading' }
  /** hidden: how many places the server left out because they failed verification. */
  | { status: 'ready'; places: Place[]; hidden: number }
  | { status: 'error'; message: string };

/** Interest order from the form groups; categories we don't know go last. */
const CATEGORY_ORDER = interestGroups.flatMap((group) => group.interests);

/** Interest -> its group key (sights, outdoors, food, nightlife, other), for the color dot. */
const GROUP_BY_INTEREST = new Map(
  interestGroups.flatMap((group) => group.interests.map((interest) => [interest, group.key])),
);

function CategoryDot({ category }: { category: string }) {
  const group = GROUP_BY_INTEREST.get(category) ?? 'other';
  return <span className={`bank-dot bank-dot-${group}`} aria-hidden="true" />;
}

/** [key, count] pairs for the keys `keyOf` gives, in `order` (unknown keys last). */
function countBy(
  places: readonly Place[],
  keyOf: (place: Place) => string | undefined,
  order: readonly string[],
): [string, number][] {
  const counts = new Map<string, number>();
  for (const place of places) {
    const key = keyOf(place);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const rank = (key: string) => {
    const index = order.indexOf(key);
    return index === -1 ? order.length : index;
  };
  return [...counts.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 400) return 'לטיול הזה אין עדיין קואורדינטות';
  if (err instanceof ApiError && err.status === 503) return 'מכסת הבקשות היומית נגמרה, נסה שוב מחר';
  return 'משהו השתבש, נסה שוב';
}

/** Google Maps link: by place id for Google places, otherwise by coordinates. */
function mapsUrl(place: Place): string {
  const params = new URLSearchParams({ api: '1', query: `${place.lat},${place.lng}` });
  if (place.source === 'google') params.set('query_place_id', place.id);
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

/**
 * The short description under the name: the server's AI wording when it arrived, else
 * the template text from the places list. Two lines are reserved, so the swap does
 * not move the card; the new text fades in.
 */
function PlaceDescriptionLine({ place, answer }: { place: Place; answer?: PlaceDescription }) {
  const ai = answer?.source === 'ai';
  const text = ai ? answer.text : (place.description ?? answer?.text);
  if (!text) return null;
  return (
    <p className="bank-place-desc">
      <span key={ai ? 'ai' : 'template'} className={`bank-place-desc-text${ai ? ' is-ai' : ''}`}>
        {text}
      </span>
      {ai && (
        <BadgeTooltip className="bank-place-desc-ai" text={BADGE_TOOLTIPS.aiDescription}>
          <SparkleIcon size={12} />
          <span className="sr-only">תיאור אוטומטי</span>
        </BadgeTooltip>
      )}
    </p>
  );
}

type Props = { token: string; tripId: string };

/** Places near the trip's hotel, with a radius select and client-side category chips. */
export function AttractionsBank({ token, tripId }: Props) {
  const { logout } = useAuth();
  const radiusId = useId();
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_RADIUS_KM);
  const [category, setCategory] = useState<string>(ALL);
  const [subcategory, setSubcategory] = useState<string>(ALL);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [sortByRating, setSortByRating] = useState(false);
  const [state, setState] = useState<PlacesState>({ status: 'loading' });
  const [cuisineStatus, setCuisineStatus] = useState<CuisineStatus>('idle');
  const cuisineAbortRef = useRef<AbortController | null>(null);
  /** Checked descriptions from the server, by place id (AI wording or the template). */
  const [descriptions, setDescriptions] = useState<Record<string, PlaceDescription>>({});
  /** Ids already asked for (answered, in flight or failed): never asked twice. */
  const requestedRef = useRef(new Set<string>());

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
                status: 'ready',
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
      .then(({ places, filteredOut }) => {
        // Only the latest request may update the state.
        if (!controller.signal.aborted) {
          setState({ status: 'ready', places, hidden: filteredOut.total });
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

  // Counts are over all loaded places (not the filtered list).
  const categories = useMemo(
    () => countBy(places, (place) => place.category, CATEGORY_ORDER),
    [places],
  );
  const subcategories = useMemo(
    () =>
      countBy(
        places.filter((place) => place.category === RESTAURANTS),
        (place) => place.subcategory,
        RESTAURANT_SUBCATEGORY_ORDER,
      ),
    [places],
  );

  // A picked chip that has no places at the new radius falls back to "all".
  const activeCategory =
    category === ALL || categories.some(([key]) => key === category) ? category : ALL;
  // The cuisine row shows while restaurants is picked (also while its cuisines load).
  const showSubcategories = activeCategory === RESTAURANTS;
  const activeSubcategory =
    showSubcategories && subcategories.some(([key]) => key === subcategory) ? subcategory : ALL;
  const filtered = filterPlaces(
    places,
    activeCategory,
    activeCategory === RESTAURANTS ? activeSubcategory : undefined,
  );
  // Sorting by rating is offered only when the server sent ratings; the list is by distance otherwise.
  const hasRatings = places.some((place) => place.rating !== undefined);
  const ratingSortActive = hasRatings && sortByRating;
  const visible = ratingSortActive ? [...filtered].sort(byRating) : filtered;

  // After the cards render: ask for AI wording for the visible places that have none yet
  // (chips, radius or "הצג עוד" bring new ones). Failures keep the template text.
  const visibleIds = visible
    .slice(0, shown)
    .map((place) => place.id)
    .join('|');
  useEffect(() => {
    if (!visibleIds) return;
    const ids = idsNeedingDescription(visibleIds.split('|'), new Set(), requestedRef.current);
    if (ids.length === 0) return;
    ids.forEach((id) => requestedRef.current.add(id));
    // Every answer is kept, even after the visible list changed: these ids are not asked again.
    for (const batch of chunk(ids, DESCRIPTIONS_PER_REQUEST)) {
      getPlaceDescriptions(token, tripId, batch)
        .then(({ descriptions: answered }) => {
          setDescriptions((current) => ({ ...current, ...answered }));
        })
        .catch(() => {
          // Silent: the template text stays.
        });
    }
  }, [visibleIds, token, tripId]);
  const restaurantCount = categories.find(([key]) => key === RESTAURANTS)?.[1] ?? 0;
  const showsGoogleContent = places.some((place) => place.source === 'google');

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
    <section className="card bank" aria-labelledby="bank-title">
      <div className="bank-header">
        <h2 id="bank-title" className="bank-title">
          בנק אטרקציות
        </h2>
        <div className="bank-controls">
          {state.status === 'ready' && hasRatings && (
            <button
              type="button"
              className="bank-chip bank-sort"
              aria-pressed={ratingSortActive}
              onClick={() => {
                setSortByRating((current) => !current);
                setShown(PAGE_SIZE);
              }}
            >
              <StarIcon size={14} />
              מיון לפי דירוג
            </button>
          )}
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

      {state.status === 'ready' && places.length > 0 && (
        <div className="bank-chips" role="group" aria-label="סינון לפי קטגוריה">
          <button
            type="button"
            className="bank-chip"
            aria-pressed={activeCategory === ALL}
            onClick={() => selectCategory(ALL)}
          >
            הכול <span className="bank-chip-count">{places.length}</span>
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
        {state.status === 'ready' && hiddenPlacesText(state.hidden) && (
          <p className="bank-hidden">
            <BadgeTooltip className="bank-hidden-note" text={BADGE_TOOLTIPS.hiddenPlaces}>
              <HelpCircleIcon size={14} />
              {hiddenPlacesText(state.hidden)}
            </BadgeTooltip>
          </p>
        )}
        {state.status === 'loading' && (
          <div role="status">
            <span className="sr-only">טוען מקומות…</span>
            <ul className="bank-list" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <li key={i} className="bank-place bank-place-skeleton">
                  <span className="skeleton skeleton-title" />
                  <span className="skeleton skeleton-line" style={{ width: '50%' }} />
                  <span className="skeleton skeleton-line" style={{ width: '80%' }} />
                  <span className="skeleton skeleton-line" style={{ width: '30%' }} />
                </li>
              ))}
            </ul>
          </div>
        )}

        {state.status === 'error' && <p className="bank-error">{state.message}</p>}

        {state.status === 'ready' && places.length === 0 && (
          <p className="bank-empty">לא נמצאו מקומות ברדיוס הזה</p>
        )}

        {state.status === 'ready' && visible.length > 0 && (
          <ul className="bank-list">
            {visible.slice(0, shown).map((place, index) => (
              <li
                key={place.id}
                className="bank-place animate-in"
                // Stagger only the newest page of cards.
                style={{ '--i': index % PAGE_SIZE } as CSSProperties}
              >
                <div className="bank-place-top">
                  <h3 className="bank-place-name">{place.name}</h3>
                  {place.verified && (
                    <BadgeTooltip className="bank-badge" text={BADGE_TOOLTIPS.verified}>
                      <CheckBadgeIcon size={14} />
                      מאומת
                    </BadgeTooltip>
                  )}
                </div>
                <PlaceDescriptionLine place={place} answer={descriptions[place.id]} />
                {place.personalized && (
                  <BadgeTooltip className="bank-personalized" text={BADGE_TOOLTIPS.personalized}>
                    <SparkleIcon size={13} />
                    מותאם לטיול שלך
                  </BadgeTooltip>
                )}
                <p className="bank-place-meta">
                  <CategoryDot category={place.category} />
                  <span className="bank-place-category">
                    {interestLabel(place.category)}
                    {place.subcategory && ` · ${restaurantSubcategoryLabel(place.subcategory)}`}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>{formatDistance(place.distanceMeters)}</span>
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
                <a
                  className="bank-place-link"
                  href={mapsUrl(place)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  פתח במפות
                  <ExternalLinkIcon size={14} />
                </a>
              </li>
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
    </section>
  );
}
