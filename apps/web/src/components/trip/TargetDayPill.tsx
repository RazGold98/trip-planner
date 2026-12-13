import { dayCounts } from '../../utils/schedule';
import { CalendarIcon, ChevronLeftIcon } from '../icons/Icons';
import { DayMenu } from '../schedule/DayMenu';
import { useSchedule } from '../schedule/schedule-context';

/** "מוסיפים ליום 3 · ג׳ 29.12 ▾": the day "+" adds to (the selected day); opens a day list. */
export function TargetDayPill() {
  const { days, items, activeDay, setActiveDay } = useSchedule();
  const day = days[activeDay];
  if (!day) return null;

  return (
    <DayMenu
      className="mt-day-pill"
      ariaLabel={`מוסיפים ליום ${activeDay + 1}, ${day.date}. החלפת היום`}
      days={days}
      counts={dayCounts(items, days.length)}
      focusDay={activeDay}
      onPick={setActiveDay}
    >
      <CalendarIcon size={15} />
      <span>
        מוסיפים ליום {activeDay + 1} · {day.date}
      </span>
      <ChevronLeftIcon size={14} className="mt-day-pill-chevron" />
    </DayMenu>
  );
}
