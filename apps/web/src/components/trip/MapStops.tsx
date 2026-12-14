import { useEffect, useRef } from 'react';
import { interestLabel } from '../../i18n/trip-labels';
import type { DayMarker } from '../../utils/day-map';
import { categoryGroup } from '../../utils/day-summary';
import { formatDistance } from '../../utils/format';
import { directionsUrl } from '../../utils/places';
import { entryKey } from '../../utils/schedule';
import { CategoryIcon } from '../CategoryIcon';
import { focusDayMapEntry, useDayMapFocus } from '../daymap/day-map-store';
import { NavigateIcon } from '../icons/Icons';
import { useSchedule } from '../schedule/schedule-context';
import { REDUCED_MOTION_QUERY, useMediaQuery } from '../schedule/useMediaQuery';

/** How long the row must rest after a swipe before the middle card is picked (ms). */
const SETTLE_MS = 140;

/**
 * The phone map's stop cards in a sideways row. Swiping to a card picks it (the map pans
 * to its pin); a pin tapped on the map (or "הצג במפה") brings its card into view.
 */
export function MapStops({ markers }: { markers: DayMarker[] }) {
  const { items, places } = useSchedule();
  const focus = useDayMapFocus();
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const listRef = useRef<HTMLOListElement>(null);
  const settleRef = useRef(0);
  const focusKeyRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    focusKeyRef.current = focus?.key;
    if (!focus) return;
    // Its card in the middle (a pin tapped, "הצג במפה"; a swipe leaves it in place).
    listRef.current?.querySelector(`[data-key="${CSS.escape(focus.key)}"]`)?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [focus, reducedMotion]);

  useEffect(() => () => window.clearTimeout(settleRef.current), []);

  function handleScroll() {
    window.clearTimeout(settleRef.current);
    settleRef.current = window.setTimeout(() => {
      const list = listRef.current;
      if (!list) return;
      const box = list.getBoundingClientRect();
      const middle = box.left + box.width / 2;
      let best: HTMLElement | null = null;
      let distance = Infinity;
      for (const card of list.querySelectorAll<HTMLElement>('[data-key]')) {
        const rect = card.getBoundingClientRect();
        const away = Math.abs(rect.left + rect.width / 2 - middle);
        if (away < distance) {
          distance = away;
          best = card;
        }
      }
      const key = best?.dataset.key;
      if (key && key !== focusKeyRef.current) focusDayMapEntry(key, 'panel');
    }, SETTLE_MS);
  }

  return (
    <ol ref={listRef} className="mt-stops" aria-label="התחנות של היום" onScroll={handleScroll}>
      {markers.map((marker) => {
        const place = places.get(marker.placeId);
        const item = items.find((entry) => entryKey(entry) === marker.key);
        const selected = focus?.key === marker.key;
        const meta = [
          item?.time,
          place && interestLabel(place.category),
          place && !place.nameUnavailable && `${formatDistance(place.distanceMeters)} מהמלון`,
        ].filter(Boolean);
        return (
          <li
            key={marker.key}
            data-key={marker.key}
            className={`mt-stop${selected ? ' is-selected' : ''}`}
          >
            <button
              type="button"
              className="mt-stop-main"
              aria-pressed={selected}
              onClick={(event) => {
                focusDayMapEntry(marker.key, 'panel');
                event.currentTarget.parentElement?.scrollIntoView({
                  behavior: reducedMotion ? 'auto' : 'smooth',
                  block: 'nearest',
                  inline: 'center',
                });
              }}
            >
              <span
                className={`mt-stop-number tl-marker-${categoryGroup(place?.category)}`}
                aria-hidden="true"
              >
                {marker.number}
              </span>
              <span className="mt-stop-icon" aria-hidden="true">
                {place && <CategoryIcon category={place.category} />}
              </span>
              <span className="mt-stop-text">
                <bdi className="mt-stop-name">
                  <span className="sr-only">{marker.number}. </span>
                  {marker.name}
                </bdi>
                <span className="mt-stop-meta">
                  {meta.map((part, index) => (
                    <span key={index} dir={index === 0 && item?.time ? 'ltr' : undefined}>
                      {index > 0 && ' · '}
                      {part}
                    </span>
                  ))}
                </span>
              </span>
            </button>
            <a
              className="mt-stop-nav"
              href={directionsUrl(marker)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`נווט אל ${marker.name} (נפתח בחלון חדש)`}
            >
              <NavigateIcon size={18} />
              <span aria-hidden="true">נווט</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
