import { useEffect, useState } from 'react';
import { type DaySummary, fullDayDate, stopsText } from '../../utils/day-summary';
import type { TripDay } from '../../utils/trip-days';
import { PhotoCredit } from '../destinations/DestinationPhoto';
import { useDestinationImage } from '../destinations/useDestinationImage';
import { useSchedule } from './schedule-context';

type Props = {
  day: TripDay;
  summary: DaySummary;
  /** One line (title and stop count): the phone drawer while the timeline is scrolled. */
  compact?: boolean;
  /** The phone drawer covers the page: the hero's photo credit is never on screen then. */
  covered?: boolean;
};

/**
 * Whether the trip hero's photo credit is on screen (the overview then does not repeat
 * it). Watched only while there is a photo.
 */
function useHeroCreditVisible(enabled: boolean): boolean {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') return;
    const credit = document.querySelector('.trip-hero .photo-credit');
    if (!credit) return;
    const observer = new IntersectionObserver((entries) =>
      setVisible(entries.some((entry) => entry.isIntersecting)),
    );
    observer.observe(credit);
    return () => observer.disconnect();
  }, [enabled]);
  return enabled && visible;
}

/** The selected day at a glance: date, a short title, one sentence and real stats. */
export function DailyOverview({ day, summary, compact = false, covered = false }: Props) {
  // The same image as the hero: cached for the session, no new request.
  const image = useDestinationImage(useSchedule().trip);
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const shown = Boolean(image && loadedUrl === image.url);
  const heroCreditVisible = useHeroCreditVisible(shown && !covered);
  const stats = [
    summary.stops > 0 ? stopsText(summary.stops) : undefined,
    summary.span,
    summary.mix,
  ].filter((part): part is string => Boolean(part));

  return (
    <section
      className={`sp-overview${compact ? ' is-compact' : ''}${shown ? ' has-photo' : ''}`}
      aria-label={`סקירה של ${day.label}`}
    >
      {image && (
        <img
          className="sp-overview-photo"
          src={image.url}
          alt=""
          decoding="async"
          onLoad={() => setLoadedUrl(image.url)}
        />
      )}
      {shown && image && !compact && !heroCreditVisible && <PhotoCredit image={image} />}
      {!compact && <p className="sp-overview-date">{fullDayDate(day.iso)}</p>}
      <h3 className="sp-overview-title">
        {summary.title}
        {compact && summary.stops > 0 && (
          <span className="sp-overview-inline-stats"> · {stopsText(summary.stops)}</span>
        )}
      </h3>
      {!compact && <p className="sp-overview-text">{summary.description}</p>}
      {!compact && stats.length > 0 && (
        <p className="sp-overview-stats" title={stats.join(' · ')}>
          {stats.map((part, index) => (
            // The time span reads left to right; the separator stays on the RTL side.
            <span key={index}>{part === summary.span ? <bdi dir="ltr">{part}</bdi> : part}</span>
          ))}
        </p>
      )}
    </section>
  );
}
