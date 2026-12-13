import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  getPlaceDetails,
  getPlacePhotoUrl,
  type PlaceDetailsResponse,
  type PlacePhoto,
} from '../api/place-details';
import type { Place } from '../api/trips';
import { useAuth } from '../auth/useAuth';
import { interestLabel, restaurantSubcategoryLabel } from '../i18n/trip-labels';
import { formatDistance } from '../utils/format';
import { scheduledHoursNote } from '../utils/opening-hours';
import { detailsSections, ratingLine, todayRowIndex, wrapIndex } from '../utils/place-details';
import {
  CheckBadgeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ExternalLinkIcon,
  StarIcon,
} from './icons/Icons';
import { ScheduleButton } from './schedule/ScheduleButton';
import { useSchedule } from './schedule/schedule-context';
import './PlaceDetailsDialog.css';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

type State =
  | { status: 'loading' }
  | { status: 'ready'; details: Extract<PlaceDetailsResponse, { available: true }> }
  | { status: 'unavailable'; dailyLimit: boolean };

type Props = {
  tripId: string;
  place: Place;
  /** The "פתח במפה" link from the card (used when Google gives no Maps link). */
  mapUrl: string;
  onClose: () => void;
  /** Opened from a schedule row: its trip day ("YYYY-MM-DD") and time ("HH:mm", if set). */
  scheduled?: { isoDate: string; time?: string | null };
};

/**
 * Details of one place, loaded from Google only now that the user opened it.
 * Accessible dialog: focus moves in and is trapped, Escape and the overlay close it,
 * focus returns to the card, the page behind does not scroll.
 */
export function PlaceDetailsDialog({ tripId, place, mapUrl, onClose, scheduled }: Props) {
  const { token } = useAuth();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    if (!token) return;
    let active = true;
    getPlaceDetails(token, tripId, place.id)
      .then((result) => {
        if (!active) return;
        setState(
          result.available
            ? { status: 'ready', details: result }
            : { status: 'unavailable', dailyLimit: result.reason === 'DAILY_LIMIT' },
        );
      })
      .catch(() => {
        if (active) setState({ status: 'unavailable', dailyLimit: false });
      });
    return () => {
      active = false;
    };
  }, [token, tripId, place.id]);

  // Focus in, page scroll locked; on close, focus back to the card's button.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      opener?.focus?.();
    };
  }, []);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || !panelRef.current) return;
    const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null,
    );
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panelRef.current)
    ) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  const details = state.status === 'ready' ? state.details : undefined;
  const sections = detailsSections(details);
  // Open or closed at the scheduled day and time (nothing when the hours are unknown).
  const hoursNote = scheduled
    ? scheduledHoursNote(details?.periods, scheduled.isoDate, scheduled.time)
    : null;
  const category =
    interestLabel(place.category) +
    (place.subcategory ? ` · ${restaurantSubcategoryLabel(place.subcategory)}` : '');

  return createPortal(
    <div
      className="pd-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="pd-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        dir="rtl"
        onKeyDown={handleKeyDown}
      >
        <button type="button" className="pd-close" aria-label="סגירה" onClick={onClose}>
          <CloseIcon size={20} />
        </button>

        <div className="pd-scroll">
          {state.status === 'loading' && (
            <span className="skeleton pd-media pd-skeleton-photo" aria-hidden="true" />
          )}
          {details && sections.photos && (
            <div className="pd-media">
              <Gallery tripId={tripId} placeId={place.id} photos={details.photos ?? []} />
            </div>
          )}

          <div className="pd-content">
            <header className="pd-header">
              <h2 id={titleId} className="pd-title">
                {place.name}
              </h2>
              <p className="pd-meta">
                <span className="pd-chip">{category}</span>
                <span>{formatDistance(place.distanceMeters)} מהמלון</span>
                {place.verified && (
                  <span className="pd-verified">
                    <CheckBadgeIcon size={14} />
                    מאומת
                  </span>
                )}
              </p>
              {details && sections.rating && (
                <p className="pd-rating">
                  <StarIcon size={16} fill="currentColor" className="pd-star" />
                  <span>{ratingLine(details.rating as number, details.ratingCount)}</span>
                </p>
              )}
            </header>

            {state.status === 'loading' && (
              <div className="pd-skeleton" role="status">
                <span className="sr-only">טוען פרטים…</span>
                <span className="skeleton skeleton-line" style={{ width: '90%' }} />
                <span className="skeleton skeleton-line" style={{ width: '70%' }} />
                <span className="skeleton skeleton-line" style={{ width: '40%' }} />
              </div>
            )}

            {state.status === 'unavailable' && (
              <p className="pd-unavailable" role="status">
                {state.dailyLimit
                  ? 'הגענו למגבלה היומית לפרטים, נסו שוב מחר'
                  : 'אין פרטים זמינים כרגע'}
              </p>
            )}

            {hoursNote && (
              <p
                className={`pd-hours-note ${hoursNote.kind === 'closed' ? 'is-closed' : 'is-open'}`}
                role={hoursNote.kind === 'closed' ? 'alert' : 'status'}
              >
                <strong>{hoursNote.text}</strong>
                {hoursNote.kind === 'closed' && hoursNote.hours && (
                  <span>
                    {hoursNote.hoursLabel} <bdi dir="ltr">{hoursNote.hours}</bdi>
                  </span>
                )}
              </p>
            )}

            {details && sections.summary && (
              <section className="pd-section">
                <span className="pd-label">תיאור מ-Google Maps</span>
                <p className="pd-summary">{details.summary}</p>
              </section>
            )}

            {details && sections.hours && (
              <HoursList
                lines={details.weekdayDescriptions ?? []}
                utcOffsetMinutes={details.utcOffsetMinutes}
              />
            )}

            {(details?.websiteUri || details?.phone) && (
              <div className="pd-links">
                {details?.websiteUri && (
                  <a
                    className="btn btn-sm btn-secondary"
                    href={details.websiteUri}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    אתר
                    <ExternalLinkIcon size={14} />
                  </a>
                )}
                {details?.phone && (
                  <a
                    className="btn btn-sm btn-secondary"
                    href={`tel:${details.phone.replace(/[^\d+]/g, '')}`}
                  >
                    <span dir="ltr">{details.phone}</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <footer className="pd-actions">
          <ScheduleButton place={place} className="pd-schedule" />
          <a
            className="btn btn-secondary"
            href={details?.googleMapsUri ?? mapUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            פתח במפה
            <ExternalLinkIcon size={14} />
          </a>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

function HoursList({ lines, utcOffsetMinutes }: { lines: string[]; utcOffsetMinutes?: number }) {
  // The time when the window opened (kept stable across re-renders).
  const [openedAt] = useState(() => Date.now());
  const { timeZone } = useSchedule();
  // Google lists Monday to Sunday; highlight "today" only for a full week.
  const today = lines.length === 7 ? todayRowIndex(openedAt, utcOffsetMinutes, timeZone) : -1;
  return (
    <section className="pd-section">
      <span className="pd-label">שעות פתיחה</span>
      <ul className="pd-hours">
        {lines.map((line, index) => (
          <li
            key={line}
            className={index === today ? 'is-today' : undefined}
            aria-current={index === today ? 'date' : undefined}
          >
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Up to 4 photos: arrows, dots, swipe; the author credit under each photo. */
function Gallery({
  tripId,
  placeId,
  photos,
}: {
  tripId: string;
  placeId: string;
  photos: PlacePhoto[];
}) {
  const { token } = useAuth();
  const [index, setIndex] = useState(0);
  const [urls, setUrls] = useState<Record<number, string | null>>({});
  const startX = useRef<number | null>(null);
  const current = photos[wrapIndex(index, photos.length)];

  useEffect(() => {
    if (!token || !current) return;
    let active = true;
    // Only the photo on screen is requested (lazy); each at most once per page session.
    getPlacePhotoUrl(token, tripId, placeId, current.index).then((url) => {
      if (active) setUrls((known) => ({ ...known, [current.index]: url }));
    });
    return () => {
      active = false;
    };
  }, [token, tripId, placeId, current]);

  if (!current) return null;
  const go = (step: number) => setIndex((i) => wrapIndex(i + step, photos.length));
  const url = urls[current.index];
  const credit = current.attributions[0];

  return (
    <section className="pd-gallery" aria-roledescription="גלריה" aria-label="תמונות">
      <div
        className="pd-photo"
        onPointerDown={(event: PointerEvent) => {
          startX.current = event.clientX;
        }}
        onPointerUp={(event: PointerEvent) => {
          if (startX.current === null) return;
          const dx = event.clientX - startX.current;
          startX.current = null;
          // RTL: a swipe to the right shows the next photo.
          if (Math.abs(dx) > 40) go(dx > 0 ? 1 : -1);
        }}
      >
        {url ? (
          <img
            src={url}
            alt={`תמונה ${current.index + 1} מתוך ${photos.length}`}
            loading="lazy"
            decoding="async"
          />
        ) : url === null ? (
          <span className="pd-photo-missing">התמונה לא זמינה כרגע</span>
        ) : (
          <span className="skeleton pd-photo-loading" aria-hidden="true" />
        )}
        {photos.length > 1 && (
          <>
            <button
              type="button"
              className="pd-arrow pd-arrow-prev"
              aria-label="התמונה הקודמת"
              onClick={() => go(-1)}
            >
              <ChevronRightIcon size={20} />
            </button>
            <button
              type="button"
              className="pd-arrow pd-arrow-next"
              aria-label="התמונה הבאה"
              onClick={() => go(1)}
            >
              <ChevronLeftIcon size={20} />
            </button>
          </>
        )}
      </div>
      {credit && (
        <p className="pd-credit">
          צילום:{' '}
          {credit.uri ? (
            <a href={credit.uri} target="_blank" rel="noopener noreferrer">
              <bdi>{credit.displayName}</bdi>
            </a>
          ) : (
            <bdi>{credit.displayName}</bdi>
          )}
        </p>
      )}
      {photos.length > 1 && (
        <div className="pd-dots">
          {photos.map((photo, i) => (
            <button
              key={photo.index}
              type="button"
              className="pd-dot"
              aria-label={`תמונה ${i + 1}`}
              aria-current={i === wrapIndex(index, photos.length) ? 'true' : undefined}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
