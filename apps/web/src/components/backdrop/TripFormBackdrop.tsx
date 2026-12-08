import { isCreditShown, TRIP_FORM_CREDIT } from '../../landing/hero-credit';
import './TripFormBackdrop.css';

/**
 * The trip form pages' decorative photo: a fixed layer behind the page content (beside the
 * sidebar on desktop), dark ink while it loads. Hidden from assistive technology.
 */
export function TripFormBackdrop() {
  return (
    <div className="trip-backdrop" aria-hidden="true">
      <picture>
        <source type="image/webp" srcSet="/backgrounds/trip-form.webp" />
        <img
          className="trip-backdrop-img"
          src="/backgrounds/trip-form.jpg"
          alt=""
          width={2000}
          height={1333}
          loading="lazy"
          decoding="async"
        />
      </picture>
    </div>
  );
}

/** The photo credit: a small pill at the end of the page, like the landing hero credit. */
export function TripFormCredit() {
  if (!isCreditShown(TRIP_FORM_CREDIT)) return null;
  return (
    <p className="trip-backdrop-credit-row">
      <a
        className="trip-backdrop-credit"
        href={TRIP_FORM_CREDIT.url}
        target="_blank"
        rel="noopener noreferrer"
        title={TRIP_FORM_CREDIT.license}
        dir="ltr"
      >
        {TRIP_FORM_CREDIT.text}
      </a>
    </p>
  );
}
