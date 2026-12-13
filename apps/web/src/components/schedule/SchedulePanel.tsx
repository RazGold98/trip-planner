import { type UIEvent, useCallback, useId, useMemo, useRef, useState } from 'react';
import type { Place } from '../../api/trips';
import { scheduledOf } from '../../utils/day-map';
import { daySummary, type SummaryEntry } from '../../utils/day-summary';
import { mapsUrl } from '../../utils/places';
import {
  blockLabel,
  type BlockType,
  cleanBlockTitle,
  MAX_BLOCK_TITLE_LENGTH,
} from '../../utils/blocks';
import { dayCounts, dayItems, entryKey, type ScheduleEntry } from '../../utils/schedule';
import { focusDayMapEntry } from '../daymap/day-map-store';
import { PlaceDetailsDialog } from '../PlaceDetailsDialog';
import { CalendarIcon, CloseIcon } from '../icons/Icons';
import { ActivityActionsSheet } from './ActivityActionsSheet';
import { BlockIcon } from './BlockIcon';
import { BuildSchedule } from './BuildSchedule';
import { DailyOverview } from './DailyOverview';
import { DaySelector } from './DaySelector';
import { ItineraryTimeline } from './ItineraryTimeline';
import { TelegramReadyButton } from './TelegramReady';
import { activitiesText } from './labels';
import { useSchedule } from './schedule-context';
import { NARROW_QUERY, REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';

type Props = {
  tripId: string;
  /** Collapse (desktop) or close (mobile drawer). */
  onHide: () => void;
  hideLabel: string;
  titleId?: string;
};

/** The overview folds to one line (phone) once the timeline scrolls past this... */
const COMPACT_FROM = 40;
/** ...and opens again near the top (a gap, so it does not flicker). */
const EXPAND_BELOW = 4;

/** Brings a section of the trip page into view under the sticky header, and focuses it. */
function reveal(selector: string, focusId: string | undefined, smooth: boolean) {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) return;
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}

/** The schedule: day chips, the day's overview and timeline, and the save status. */
export function SchedulePanel({ tripId, onHide, hideLabel, titleId }: Props) {
  const schedule = useSchedule();
  const fallbackTitleId = useId();
  const listId = useId();
  const narrow = useMediaQuery(NARROW_QUERY);
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const [opened, setOpened] = useState<{ place: Place; item: ScheduleEntry } | null>(null);
  const [actions, setActions] = useState<{ key: string; trigger: HTMLButtonElement } | null>(null);
  const [editing, setEditing] = useState(false);
  const [compact, setCompact] = useState(false);
  const addStopRef = useRef<HTMLButtonElement>(null);
  const { days, activeDay, items, places } = schedule;
  const counts = dayCounts(items, days.length);
  const list = useMemo(() => dayItems(items, activeDay), [items, activeDay]);
  const timedCount = list.filter((item) => item.time).length;
  const day = days[activeDay];
  const summary = useMemo(() => {
    const entries: SummaryEntry[] = list.map((item) =>
      item.kind === 'place'
        ? { kind: 'place', category: places.get(item.placeId)?.category, time: item.time }
        : { kind: 'block', blockType: item.blockType, time: item.time },
    );
    return daySummary({ entries, dayIndex: activeDay, dayCount: days.length });
  }, [list, places, activeDay, days.length]);

  const actionTrigger = actions?.trigger;
  const closeActions = useCallback(() => {
    const trigger = actionTrigger;
    setActions(null);
    // Back to the entry (if it is still there), else to "הוסף תחנה ליום".
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : addStopRef.current)?.focus());
  }, [actionTrigger]);

  function handleScroll(event: UIEvent<HTMLDivElement>) {
    if (!narrow) return;
    const top = event.currentTarget.scrollTop;
    if (!compact && top > COMPACT_FROM) setCompact(true);
    else if (compact && top < EXPAND_BELOW) setCompact(false);
  }

  /** Phone: the drawer closes first (it covers the page); the day stays selected. */
  function leaveTo(selector: string, focusId?: string) {
    if (narrow) {
      onHide();
      // After the drawer has returned focus to its button.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => reveal(selector, focusId, !reducedMotion)),
      );
    } else {
      reveal(selector, focusId, !reducedMotion);
    }
  }

  function showOnMap(key: string) {
    setActions(null);
    focusDayMapEntry(key, 'panel');
    leaveTo('.day-map');
  }

  const showTools = list.length > 1;

  return (
    <div className="sp" dir="rtl">
      <header className="sp-header">
        <div>
          <h2 id={titleId ?? fallbackTitleId} className="sp-title">
            הלוז שלי
          </h2>
          <p className="sp-subtitle">{activitiesText(items.length)}</p>
        </div>
        <button type="button" className="sp-icon-btn" aria-label={hideLabel} onClick={onHide}>
          <CloseIcon size={18} />
        </button>
      </header>

      {schedule.droppedCount > 0 && (
        <p className="sp-notice" role="status">
          <CalendarIcon size={16} className="sp-notice-icon" />
          <span>
            {schedule.droppedCount === 1
              ? 'פעילות אחת הוסרה כי היום שלה כבר לא בטיול'
              : `${schedule.droppedCount} פעילויות הוסרו כי הימים שלהן כבר לא בטיול`}
          </span>
          <button
            type="button"
            className="sp-icon-btn sp-notice-close"
            aria-label="סגירת ההודעה"
            onClick={schedule.dismissDropped}
          >
            <CloseIcon size={14} />
          </button>
        </p>
      )}

      {schedule.status === 'ready' && <BuildSchedule />}

      {schedule.status === 'loading' && (
        <div className="sp-body" role="status">
          <span className="sr-only">טוען את הלוז…</span>
          <div className="sp-tabs" aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <span key={i} className="skeleton sp-tab-skeleton" />
            ))}
          </div>
          <span className="skeleton sp-overview-skeleton" aria-hidden="true" />
          <ul className="tl-list" aria-hidden="true">
            {[0, 1].map((i) => (
              <li key={i} className="tl-entry is-place">
                <div className="tl-row">
                  <span className="tl-time" />
                  <span className="tl-rail" />
                  <span className="tl-main">
                    <span className="tl-thumb skeleton" />
                    <span className="skeleton skeleton-line" style={{ width: '60%' }} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {schedule.status === 'error' && (
        <div className="sp-body sp-load-error">
          <p>טעינת הלוז נכשלה</p>
          <button type="button" className="btn btn-sm btn-secondary" onClick={schedule.reload}>
            נסה שוב
          </button>
        </div>
      )}

      {schedule.status === 'ready' && day && (
        <div className="sp-body" onScroll={handleScroll}>
          <div className="sp-day-head">
            <DaySelector counts={counts} listId={listId} />
            <DailyOverview
              day={day}
              summary={summary}
              compact={narrow && compact}
              covered={narrow}
            />
          </div>
          {showTools && (
            <div className="sp-day-tools">
              <button
                type="button"
                className="sp-text-btn"
                disabled={timedCount === 0}
                title={timedCount === 0 ? 'הוסיפו שעה לפחות לפעילות אחת' : undefined}
                onClick={() => schedule.sortByTime(activeDay)}
              >
                סדר לפי שעה
              </button>
              <button
                type="button"
                className="sp-text-btn"
                aria-pressed={editing}
                onClick={() => setEditing((current) => !current)}
              >
                {editing ? 'סיום עריכה' : 'עריכה'}
              </button>
            </div>
          )}
          <ItineraryTimeline
            id={listId}
            dayIndex={activeDay}
            list={list}
            tripId={tripId}
            editing={editing && showTools}
            onOpen={(key, trigger) => {
              focusDayMapEntry(key, 'panel');
              setActions({ key, trigger });
            }}
            onAddStop={() => leaveTo('.bank', 'bank-title')}
            addStopRef={addStopRef}
          />
          <BlockButtons />
        </div>
      )}

      <footer className="sp-footer">
        <SaveStatus />
        <TelegramReadyButton tripId={tripId} />
      </footer>

      {actions && (
        <ActivityActionsSheet
          key={actions.key}
          entryKeyValue={actions.key}
          trigger={actions.trigger}
          narrow={narrow}
          onClose={closeActions}
          onDetails={(place) => {
            const item = items.find((entry) => entryKey(entry) === actions.key);
            // Focus back on the entry first: the details window returns focus there.
            actions.trigger.focus();
            setActions(null);
            if (item) setOpened({ place, item });
          }}
          onShowOnMap={showOnMap}
        />
      )}

      {opened && (
        <PlaceDetailsDialog
          tripId={tripId}
          place={opened.place}
          mapUrl={mapsUrl(opened.place)}
          scheduled={scheduledOf(opened.item, days)}
          onClose={() => setOpened(null)}
        />
      )}
    </div>
  );
}

function SaveStatus() {
  const { saveStatus, retrySave } = useSchedule();
  if (saveStatus === 'failed') {
    return (
      <p className="sp-save sp-save-failed" role="alert">
        <button type="button" className="sp-retry" onClick={retrySave}>
          השמירה נכשלה, נסה שוב
        </button>
      </p>
    );
  }
  return (
    <p className="sp-save" role="status">
      {saveStatus === 'saving' ? 'שומר...' : saveStatus === 'saved' ? 'נשמר' : ''}
    </p>
  );
}

const FIXED_BLOCKS: BlockType[] = ['AIRPORT_ARRIVAL', 'REST', 'NAP'];

/** Pill buttons under the day's list: add a block to the open day. */
function BlockButtons() {
  const schedule = useSchedule();
  const [customOpen, setCustomOpen] = useState(false);
  const [title, setTitle] = useState('');
  const customButtonRef = useRef<HTMLButtonElement>(null);
  const blocked = schedule.addBlocked;
  const day = schedule.days[schedule.activeDay];

  function closeCustom() {
    setCustomOpen(false);
    setTitle('');
    requestAnimationFrame(() => customButtonRef.current?.focus());
  }

  return (
    <div className="sp-blocks" role="group" aria-label={`הוספת בלוק ל${day?.label ?? 'יום'}`}>
      <div className="sp-blocks-row">
        {FIXED_BLOCKS.map((type) => (
          <button
            key={type}
            type="button"
            className="sp-block-btn"
            disabled={Boolean(blocked)}
            aria-label={`הוסף ${blockLabel(type)} ל${day?.label ?? 'יום'}`}
            onClick={() => schedule.addBlock(type)}
          >
            <BlockIcon type={type} size={14} />
            {blockLabel(type)}
          </button>
        ))}
        <button
          ref={customButtonRef}
          type="button"
          className="sp-block-btn"
          disabled={Boolean(blocked)}
          aria-expanded={customOpen}
          aria-label={`הוסף ${blockLabel('CUSTOM')} ל${day?.label ?? 'יום'}`}
          onClick={() => (customOpen ? closeCustom() : setCustomOpen(true))}
        >
          <BlockIcon type="CUSTOM" size={14} />
          {blockLabel('CUSTOM')}
        </button>
      </div>
      {customOpen && !blocked && (
        <form
          className="sp-custom"
          onSubmit={(event) => {
            event.preventDefault();
            if (!cleanBlockTitle(title)) return;
            if (schedule.addBlock('CUSTOM', title)) closeCustom();
          }}
        >
          <input
            className="field-input sp-custom-input"
            type="text"
            dir="auto"
            aria-label="שם הבלוק החופשי"
            placeholder="למשל: ארוחה משפחתית"
            maxLength={MAX_BLOCK_TITLE_LENGTH}
            required
            value={title}
            autoFocus
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closeCustom();
              }
            }}
          />
          <button
            type="submit"
            className="btn btn-sm btn-secondary"
            disabled={!cleanBlockTitle(title)}
          >
            הוסף
          </button>
        </form>
      )}
      {blocked && <p className="sp-blocks-limit">{schedule.limitText(blocked)}</p>}
    </div>
  );
}
