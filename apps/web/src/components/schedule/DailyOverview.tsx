import { type DaySummary, fullDayDate, stopsText } from '../../utils/day-summary';
import type { TripDay } from '../../utils/trip-days';

type Props = {
  day: TripDay;
  summary: DaySummary;
  /** One line (title and stop count): the phone drawer while the timeline is scrolled. */
  compact?: boolean;
};

/** The selected day at a glance: date, a short title, one sentence and real stats. */
export function DailyOverview({ day, summary, compact = false }: Props) {
  const stats = [
    summary.stops > 0 ? stopsText(summary.stops) : undefined,
    summary.span,
    summary.mix,
  ].filter((part): part is string => Boolean(part));

  return (
    <section
      className={`sp-overview${compact ? ' is-compact' : ''}`}
      aria-label={`סקירה של ${day.label}`}
    >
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
