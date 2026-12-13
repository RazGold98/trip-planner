import { useEffect, useState } from 'react';
import { type DaySummary, fullDayDate, stopsText } from '../../utils/day-summary';
import type { TripDay } from '../../utils/trip-days';
import { PhotoCredit } from '../destinations/DestinationPhoto';
import { useDestinationImage } from '../destinations/useDestinationImage';
import { useSchedule } from './schedule-context';

type Props = {
  day: TripDay;
  summary: DaySummary;
  /** The phone's "לוז" tab: plain text on the page, no dark card or photo (saves height). */
  light?: boolean;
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
export function DailyOverview({ day, summary, light = false }: Props) {
  // The same image as the hero: cached for the session, no new request.
  const image = useDestinationImage(useSchedule().trip, !light);
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const shown = Boolean(image && loadedUrl === image.url) && !light;
  const heroCreditVisible = useHeroCreditVisible(shown);
  const stats = [
    summary.stops > 0 ? stopsText(summary.stops) : undefined,
    summary.span,
    summary.mix,
  ].filter((part): part is string => Boolean(part));

  return (
    <section
      className={`sp-overview${light ? ' is-light' : ''}${shown ? ' has-photo' : ''}`}
      aria-label={`סקירה של ${day.label}`}
    >
      {image && !light && (
        <img
          className="sp-overview-photo"
          src={image.url}
          alt=""
          decoding="async"
          onLoad={() => setLoadedUrl(image.url)}
        />
      )}
      {shown && image && !heroCreditVisible && <PhotoCredit image={image} />}
      <p className="sp-overview-date">{fullDayDate(day.iso)}</p>
      <h3 className="sp-overview-title">{summary.title}</h3>
      {!light && <p className="sp-overview-text">{summary.description}</p>}
      {stats.length > 0 && (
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
