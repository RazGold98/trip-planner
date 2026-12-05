import type { Place } from '../../api/trips';
import { dayCounts, placeKey } from '../../utils/schedule';
import { PlusIcon } from '../icons/Icons';
import { DayMenu } from './DayMenu';
import { useSchedule } from './schedule-context';

/** "הוסף ליום" (pick a day), or "הסר מהלוז" when the place is already in the schedule. */
export function ScheduleButton({
  place,
  className = '',
  primary = false,
}: {
  place: Place;
  className?: string;
  /** A solid black pill (the details window); otherwise a black outline pill. */
  primary?: boolean;
}) {
  const look = primary ? 'btn-primary' : 'btn-secondary';
  const schedule = useSchedule();
  const day = schedule.dayOf(place.id);
  const ready = schedule.status === 'ready' && schedule.days.length > 0;

  if (day !== undefined) {
    return (
      <button
        type="button"
        className={`btn btn-sm ${look} sp-add ${className}`}
        aria-label={`הסר את ${place.name} מהלוז`}
        onClick={() => schedule.remove(placeKey(place.id))}
      >
        הסר מהלוז
      </button>
    );
  }

  // A one-day trip has nothing to pick.
  if (ready && schedule.days.length === 1) {
    return (
      <button
        type="button"
        className={`btn btn-sm ${look} sp-add ${className}`}
        aria-label={`הוסף את ${place.name} ללוז`}
        onClick={() => schedule.add(place, 0)}
      >
        <PlusIcon size={14} />
        הוסף ליום
      </button>
    );
  }

  return (
    <DayMenu
      className={`btn btn-sm ${look} sp-add ${className}`}
      ariaLabel={`הוסף את ${place.name} ליום בלוז`}
      days={schedule.days}
      counts={dayCounts(schedule.items, schedule.days.length)}
      disabled={!ready}
      onPick={(dayIndex) => schedule.add(place, dayIndex)}
    >
      <PlusIcon size={14} />
      הוסף ליום
    </DayMenu>
  );
}

/** "בלוז · יום N" on a scheduled place's card. */
export function ScheduledBadge({ placeId }: { placeId: string }) {
  const day = useSchedule().dayOf(placeId);
  if (day === undefined) return null;
  return <span className="sp-badge">בלוז · יום {day + 1}</span>;
}
