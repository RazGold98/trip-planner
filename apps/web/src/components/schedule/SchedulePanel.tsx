import { type TouchEvent, useCallback, useId, useMemo, useRef, useState } from 'react';
import type { Place } from '../../api/trips';
import { dayNumbers, scheduledOf } from '../../utils/day-map';
import { swipeDayStep } from '../../utils/day-swipe';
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
import { useTripSheets } from '../trip/trip-sheets';
import {
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  CompassIcon,
  MapIcon,
  PencilIcon,
  ReorderIcon,
  SparklesIcon,
} from '../icons/Icons';
import { ActivityActionsSheet } from './ActivityActionsSheet';
import { BlockIcon } from './BlockIcon';
import { BuildSchedule } from './BuildSchedule';
import { DailyOverview } from './DailyOverview';
import { DaySelector } from './DaySelector';
import { ItineraryTimeline } from './ItineraryTimeline';
import { TelegramReadyButton } from './TelegramReady';
import { activitiesText } from './labels';
import { useSchedule } from './schedule-context';
import { useStuck } from './useStuck';
import type { TripTab } from '../../utils/trip-tabs';
import { NARROW_QUERY, REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';

type Props = {
  tripId: string;
  /**
   * 'panel': the desktop side panel (header with collapse, "הטיול מוכן" in the footer).
   * 'tab': the phone's "לוז" tab (no header; other tabs take the map, bank and bot).
   */
  variant?: 'panel' | 'tab';
  /** Collapse the desktop panel. */
  onHide?: () => void;
  hideLabel?: string;
  titleId?: string;
  /** The phone: go to another tab ("הוסף תחנה ליום", "אבחר בעצמי" -> גלה). */
  onTab?: (tab: TripTab) => void;
};

/** Brings a section of the trip page into view under the sticky header, and focuses it. */
function reveal(selector: string, focusId: string | undefined, smooth: boolean) {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) return;
  target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
}

/** The schedule: day chips, the day's overview and timeline, and the save status. */
export function SchedulePanel({
  tripId,
  variant = 'panel',
  onHide,
  hideLabel,
  titleId,
  onTab,
}: Props) {
  const isTab = variant === 'tab';
  const schedule = useSchedule();
  // The phone: the page's shared sheets (the bank opens the same ones).
  const sheets = useTripSheets();
  const fallbackTitleId = useId();
  const listId = useId();
  const narrow = useMediaQuery(NARROW_QUERY);
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const [opened, setOpened] = useState<{ place: Place; item: ScheduleEntry } | null>(null);
  const [actions, setActions] = useState<{ key: string; trigger: HTMLButtonElement } | null>(null);
  const [editing, setEditing] = useState(false);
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
  // Each located stop shows its map pin's number.
  const numbers = useMemo(() => dayNumbers(items, activeDay, places), [items, activeDay, places]);
  const swipe = useDaySwipe(isTab && !editing);
  // The phone's sticky day tiles get a bottom line only while they are stuck.
  const { sentinelRef, stuck } = useStuck(isTab && schedule.status === 'ready');

  const actionTrigger = actions?.trigger;
  const closeActions = useCallback(() => {
    const trigger = actionTrigger;
    setActions(null);
    // Back to the entry (if it is still there), else to "הוסף תחנה ליום".
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : addStopRef.current)?.focus());
  }, [actionTrigger]);

  function showOnMap(key: string) {
    setActions(null);
    focusDayMapEntry(key, 'panel');
    reveal('.day-map', undefined, !reducedMotion);
  }

  function addStop() {
    // The selected day stays the target (the bank's day list starts on it).
    if (isTab) onTab?.('discover');
    else reveal('.bank', 'bank-title', !reducedMotion);
  }

  const showTools = list.length > 1;

  return (
    <div className={`sp${isTab ? ' is-tab' : ''}`} dir="rtl">
      {isTab ? (
        <h2 id={titleId ?? fallbackTitleId} className="sr-only">
          הלוז שלי
        </h2>
      ) : (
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
      )}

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

      {schedule.status === 'ready' && (!isTab || list.length > 0) && (
        <BuildSchedule showButton={!isTab} />
      )}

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
        <div className="sp-body" {...swipe}>
          <div className="sp-day-head">
            {isTab && <span ref={sentinelRef} className="sp-stuck-sentinel" aria-hidden="true" />}
            <DaySelector counts={counts} listId={listId} stuck={stuck} />
            <DailyOverview day={day} summary={summary} light={isTab} />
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
                <ReorderIcon size={16} />
                סדר לפי שעה
              </button>
              <button
                type="button"
                className="sp-text-btn"
                aria-pressed={editing}
                onClick={() => setEditing((current) => !current)}
              >
                {editing ? <CheckIcon size={16} /> : <PencilIcon size={16} />}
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
              if (sheets) {
                sheets.openActions(key, trigger);
                return;
              }
              focusDayMapEntry(key, 'panel');
              setActions({ key, trigger });
            }}
            onAddStop={addStop}
            addStopRef={addStopRef}
            addLabel={isTab ? `הוסף תחנה ליום ${activeDay + 1}` : undefined}
            numbers={numbers}
            longPress={isTab}
            empty={isTab ? <EmptyDay onDiscover={() => onTab?.('discover')} /> : undefined}
          />
          {!(isTab && list.length === 0) && <BlockButtons />}
          {isTab && list.length > 0 && (
            <div className="sp-day-end">
              {showTools && (
                <button
                  type="button"
                  className="sp-day-end-tile"
                  aria-pressed={editing}
                  onClick={() => setEditing((current) => !current)}
                >
                  {editing ? <CheckIcon /> : <PencilIcon />}
                  {editing ? 'סיום עריכה' : 'עריכת היום'}
                </button>
              )}
              <button type="button" className="sp-day-end-tile" onClick={() => onTab?.('map')}>
                <MapIcon />
                פתיחה במפה
              </button>
            </div>
          )}
        </div>
      )}

      <footer className="sp-footer">
        <SaveStatus />
        {!isTab && <TelegramReadyButton tripId={tripId} />}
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

/**
 * The phone: a sideways swipe on the day changes it (past a threshold, never during a
 * drag or over the day chips, which scroll sideways). Listeners are passive: vertical
 * scroll is never blocked.
 */
function useDaySwipe(enabled: boolean) {
  const { activeDay, setActiveDay, dragging } = useSchedule();
  const start = useRef<{ x: number; y: number; cancelled: boolean } | null>(null);

  if (!enabled) return {};
  return {
    onTouchStart(event: TouchEvent<HTMLElement>) {
      const target = event.target as Element;
      const ignore =
        event.touches.length > 1 || target.closest('.sp-tabs, input, textarea, .sp-custom');
      const touch = event.touches[0];
      start.current = ignore ? null : { x: touch.clientX, y: touch.clientY, cancelled: false };
    },
    onTouchMove(event: TouchEvent<HTMLElement>) {
      // A long-press drag (or a second finger) is not a swipe.
      if (start.current && (dragging || event.touches.length > 1)) start.current.cancelled = true;
    },
    onTouchEnd(event: TouchEvent<HTMLElement>) {
      const from = start.current;
      start.current = null;
      if (!from || from.cancelled || dragging) return;
      const touch = event.changedTouches[0];
      const step = swipeDayStep(touch.clientX - from.x, touch.clientY - from.y);
      if (step !== 0) setActiveDay(activeDay + step);
    },
    onTouchCancel() {
      start.current = null;
    },
  };
}

/** The phone's empty day: build a schedule, pick places yourself, or add a block. */
function EmptyDay({ onDiscover }: { onDiscover: () => void }) {
  const schedule = useSchedule();
  const tripEmpty = schedule.items.length === 0;
  const blocked = Boolean(schedule.addBlocked);

  return (
    <div className="sp-empty-day">
      <span className="sp-empty-day-icon" aria-hidden="true">
        <SparklesIcon size={28} />
      </span>
      <p className="sp-empty-day-title">{tripEmpty ? 'הלוז עוד ריק' : 'היום הזה עוד ריק'}</p>
      <p className="sp-empty-day-text">
        {tripEmpty
          ? 'נבנה לך לוז לכל הימים מתוך המקומות שמצאנו ליד המלון. אחר כך משנים מה שרוצים.'
          : 'אפשר לבחור מקומות ליום הזה, או לבנות לוז חדש לכל הטיול.'}
      </p>
      {/* A trip with stops on other days: picking for this day comes first; building
          replaces the whole schedule (after the usual question). */}
      {tripEmpty && <BuildSchedule />}
      <button
        type="button"
        className={`btn ${tripEmpty ? 'btn-secondary' : 'btn-primary'} sp-empty-day-pick`}
        onClick={onDiscover}
      >
        <CompassIcon size={18} />
        אבחר בעצמי
      </button>
      {!tripEmpty && <BuildSchedule secondary />}
      <p className="sp-empty-day-blocks">
        או הוסף בלוק:{' '}
        {FIXED_BLOCKS.map((type, index) => (
          <span key={type}>
            {index > 0 && ' · '}
            <button
              type="button"
              className="sp-empty-day-block"
              disabled={blocked}
              onClick={() => schedule.addBlock(type)}
            >
              {blockLabel(type)}
            </button>
          </span>
        ))}
      </p>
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
