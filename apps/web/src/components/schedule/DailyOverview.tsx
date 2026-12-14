import { type ReactNode, useEffect, useState } from 'react';
import {
  DAY_SUMMARY_TEXTS,
  type DaySummary,
  fullDayDate,
  stopsText,
} from '../../utils/day-summary';
import type { TripDay } from '../../utils/trip-days';
import { PhotoCredit } from '../destinations/DestinationPhoto';
import { useDestinationImage } from '../destinations/useDestinationImage';
import { ClockIcon, LayersIcon, MapPinIcon } from '../icons/Icons';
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
      {(!light || summary.description !== DAY_SUMMARY_TEXTS.emptyDescription) && (
        <p className="sp-overview-text">{summary.description}</p>
      )}
      {light ? (
        <StatPills summary={summary} />
      ) : (
        stats.length > 0 && (
          <p className="sp-overview-stats" title={stats.join(' · ')}>
            {stats.map((part, index) => (
              // The time span reads left to right; the separator stays on the RTL side.
              <span key={index}>{part === summary.span ? <bdi dir="ltr">{part}</bdi> : part}</span>
            ))}
          </p>
        )
      )}
    </section>
  );
}

/** The phone: the day's real stats as small pills, each with its icon (only what exists). */
function StatPills({ summary }: { summary: DaySummary }) {
  const pills = [
    summary.stops > 0 && { icon: <MapPinIcon size={14} />, text: stopsText(summary.stops) },
    summary.span && {
      icon: <ClockIcon size={14} />,
      text: <bdi dir="ltr">{summary.span}</bdi>,
    },
    summary.mix && { icon: <LayersIcon size={14} />, text: summary.mix },
  ].filter((pill) => Boolean(pill)) as { icon: ReactNode; text: ReactNode }[];
  if (pills.length === 0) return null;
  return (
    <ul className="sp-stat-pills">
      {pills.map((pill, index) => (
        <li key={index} className="sp-stat-pill">
          <span aria-hidden="true">{pill.icon}</span>
          {pill.text}
        </li>
      ))}
    </ul>
  );
}
