import {
  closestCenter,
  type CollisionDetection,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  type Announcements,
  pointerWithin,
  PointerSensor,
  type PointerSensorOptions,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ApiError } from '../../api/request';
import {
  conflictSchedule,
  generateSchedule,
  getSchedule,
  resolvePlaces,
  saveSchedule,
  type ScheduleResponse,
} from '../../api/schedule';
import type { Place, Trip } from '../../api/trips';
import { useAuth } from '../../auth/useAuth';
import { type BlockType, blockTitle } from '../../utils/blocks';
import {
  autoBuildDecision,
  BUILD_TEXTS,
  buildErrorKind,
  type BuildEvent,
  type BuildState,
  buildStep,
  canApplyAutoBuild,
  initialBuildState,
  schedulePlaceIds,
  statsMessage,
  usablePlaceCount,
  userHasActed,
} from '../../utils/build-schedule';
import {
  addBlock as addBlockOp,
  addError,
  addItem,
  adoptItemIds,
  dayItems,
  entryKey,
  fromServer,
  MAX_ITEMS_PER_DAY,
  missingOutcome,
  MAX_SCHEDULE_ITEMS,
  moveItem,
  removeItem,
  type ScheduleEntry,
  type ScheduleError,
  setNote as setNoteOp,
  setTime as setTimeOp,
  setTitle as setTitleOp,
  sortDayByTime,
  toPayload,
} from '../../utils/schedule';
import { tripDays } from '../../utils/trip-days';
import { CategoryDot } from '../CategoryDot';
import { BlockIcon } from './BlockIcon';
import { AutosaveRunner } from './autosave-runner';
import {
  type DragData,
  type DropData,
  type ToastAction,
  type MissingReason,
  type SaveOutcome,
  type SaveStatus,
  ScheduleContext,
  type ScheduleContextValue,
} from './schedule-context';
import { NARROW_QUERY, REDUCED_MOTION_QUERY, useMediaQuery } from './useMediaQuery';
import './Schedule.css';
import './Timeline.css';

/** At most this many ids per resolve call (the server's limit). */
const RESOLVE_BATCH = 10;
/** Resolve waits this long for the bank's places (they may already have the names). */
const BANK_WAIT_MS = 4000;
const TOAST_MS = 4000;
/** A toast with buttons stays longer (time to reach them). */
const TOAST_ACTIONS_MS = 5000;
/** "הטיול מוכן" waits at most this long for unsent changes to be saved. */
const SAVE_NOW_WAIT_MS = 10_000;

/**
 * Places resolved in this browser session, by "tripId:placeId". Each id is asked once per
 * session; coming back to the trip uses the answer again.
 */
const resolvedThisSession = new Map<string, Place | MissingReason>();

const ERROR_TEXT: Record<ScheduleError, string> = {
  DUPLICATE: 'המקום כבר בלוז',
  DAY_FULL: `ביום הזה כבר יש ${MAX_ITEMS_PER_DAY} פעילויות, זה המקסימום ליום`,
  TRIP_FULL: `בלוז כבר יש ${MAX_SCHEDULE_ITEMS} פעילויות, זה המקסימום לטיול`,
  NOT_FOUND: 'המקום כבר לא בלוז',
  BAD_DAY: 'היום הזה לא בטיול',
  BAD_TITLE: 'כתבו שם לבלוק (עד 40 תווים)',
};

/** Pointer drags for mouse and pen only; touch has its own sensor (long press). */
class MousePointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: 'onPointerDown' as const,
      handler: ({ nativeEvent }: ReactPointerEvent, { onActivation }: PointerSensorOptions) => {
        if (
          nativeEvent.pointerType === 'touch' ||
          !nativeEvent.isPrimary ||
          nativeEvent.button !== 0
        ) {
          return false;
        }
        onActivation?.({ event: nativeEvent });
        return true;
      },
    },
  ];
}

/** Under the pointer: a day tab first, then a row, then a list; else the nearest. */
const PRIORITY: Record<DropData['kind'], number> = { day: 0, item: 1, list: 2, fab: 3 };
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  if (within.length > 0) {
    const kind = (id: string | number) =>
      (args.droppableContainers.find((c) => c.id === id)?.data.current as DropData | undefined)
        ?.kind ?? 'fab';
    return [...within].sort((a, b) => PRIORITY[kind(a.id)] - PRIORITY[kind(b.id)]);
  }
  return closestCenter(args);
};

const SCREEN_READER_INSTRUCTIONS =
  'כדי להזיז פעילות, לחצו רווח או Enter על ידית הגרירה. השתמשו בחצים למעלה ולמטה כדי להזיז אותה, ' +
  'לחצו שוב רווח או Enter כדי לשחרר, או Escape כדי לבטל.';

type Props = {
  token: string;
  trip: Trip;
  /** The trip was just created: build a first schedule once the bank has loaded. */
  autoBuild?: boolean;
  /** The day selected first (0-based), e.g. from the address on a phone. */
  initialDay?: number;
  children: ReactNode;
};

/** Loads, edits and autosaves the trip's schedule; hosts drag and drop for the bank and the panel. */
export function ScheduleProvider({
  token,
  trip,
  autoBuild = false,
  initialDay = 0,
  children,
}: Props) {
  const { logout } = useAuth();
  const tripId = trip._id;
  const days = useMemo(
    () => tripDays(trip.startDate, trip.endDate),
    [trip.startDate, trip.endDate],
  );
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const narrow = useMediaQuery(NARROW_QUERY);

  const [status, setStatus] = useState<ScheduleContextValue['status']>('loading');
  const [loadKey, setLoadKey] = useState(0);
  const [items, setItems] = useState<ScheduleEntry[]>([]);
  const itemsRef = useRef<ScheduleEntry[]>([]);
  const versionRef = useRef(0);
  const [places, setPlaces] = useState<ReadonlyMap<string, Place>>(() => new Map());
  const [missing, setMissing] = useState<ReadonlyMap<string, MissingReason>>(() => new Map());
  const [bankSettled, setBankSettled] = useState(false);
  // The bank's FIRST load only (not the 4-second fallback of bankSettled): usable places,
  // 'failed', or null while loading. Later loads (another radius) do not change it.
  const [firstBank, setFirstBank] = useState<number | 'failed' | null>(null);
  const [activeDay, setActiveDayState] = useState(initialDay);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [droppedCount, setDroppedCount] = useState(0);
  const [toast, setToast] = useState<{
    id: number;
    text: string;
    actions?: readonly ToastAction[];
  } | null>(null);
  const [liveText, setLiveText] = useState('');
  const [dragging, setDragging] = useState<DragData | null>(null);
  const [editSeq, setEditSeq] = useState(0);
  /** How the latest save request went (read by replaceAll). */
  const lastOutcomeRef = useRef<SaveOutcome | null>(null);

  /** A short calm message: shown as a toast and read by screen readers. */
  const notify = useCallback((text: string, actions?: readonly ToastAction[]) => {
    setToast({ id: Date.now(), text, actions: actions?.length ? actions : undefined });
    setLiveText(text);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.actions ? TOAST_ACTIONS_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const learnPlaces = useCallback((list: readonly Place[]) => {
    if (list.length === 0) return;
    setPlaces((current) => {
      const next = new Map(current);
      for (const place of list) next.set(place.id, place);
      return next;
    });
  }, []);

  const applyServer = useCallback(
    (schedule: ScheduleResponse) => {
      versionRef.current = schedule.version;
      const next = fromServer(schedule.items);
      itemsRef.current = next;
      setItems(next);
      learnPlaces(schedule.items.flatMap((item) => (item.place ? [item.place] : [])));
    },
    [learnPlaces],
  );

  // The latest values for the save request (read only when it is sent).
  const sessionRef = useRef({ token, tripId, logout, applyServer, notify, learnPlaces });
  useEffect(() => {
    sessionRef.current = { token, tripId, logout, applyServer, notify, learnPlaces };
  });

  // Created on first use (in handlers and effects only), then the same one for this trip.
  const runnerRef = useRef<AutosaveRunner | null>(null);
  const getRunner = useCallback((): AutosaveRunner => {
    runnerRef.current ??= new AutosaveRunner(
      async (): Promise<SaveOutcome> => {
        const session = sessionRef.current;
        try {
          const saved = await saveSchedule(session.token, session.tripId, {
            version: versionRef.current,
            items: toPayload(itemsRef.current),
          });
          versionRef.current = saved.version;
          // Keep local edits made during the save; take the server's item ids.
          itemsRef.current = adoptItemIds(itemsRef.current, saved.items);
          setItems(itemsRef.current);
          session.learnPlaces(saved.items.flatMap((item) => (item.place ? [item.place] : [])));
          lastOutcomeRef.current = 'ok';
          return 'ok';
        } catch (err) {
          if (err instanceof ApiError && err.status === 409) {
            const current = conflictSchedule(err.data);
            if (current) session.applyServer(current);
            else
              await getSchedule(session.token, session.tripId)
                .then(session.applyServer)
                .catch(() => undefined);
            session.notify('הלוז עודכן ממקום אחר');
            lastOutcomeRef.current = 'conflict';
            return 'conflict';
          }
          if (err instanceof ApiError && err.status === 401) session.logout();
          lastOutcomeRef.current = 'error';
          return 'error';
        }
      },
      (state, event) => {
        if (state.failed) setSaveStatus('failed');
        else if (state.dirty || state.inFlight) setSaveStatus('saving');
        else if (event === 'SAVE_OK' || event === 'SAVE_CONFLICT') setSaveStatus('saved');
      },
    );
    return runnerRef.current;
  }, []);

  /** Sends unsent changes and waits for the answer (at most 10 seconds). */
  const saveNow = useCallback(async (): Promise<boolean> => {
    const runner = getRunner();
    runner.flush();
    const deadline = Date.now() + SAVE_NOW_WAIT_MS;
    while (runner.pending && !runner.failed && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return !runner.pending;
  }, [getRunner]);

  // Load (and reload after an error).
  useEffect(() => {
    const controller = new AbortController();
    getSchedule(token, tripId, { signal: controller.signal })
      .then((schedule) => {
        if (controller.signal.aborted) return;
        applyServer(schedule);
        setStatus('ready');
        if (schedule.droppedCount > 0) {
          setDroppedCount(schedule.droppedCount);
          // Save now so the removed days are gone from the server too (the notice shows once).
          getRunner().change();
        }
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        setStatus('error');
      });
    return () => controller.abort();
  }, [token, tripId, loadKey, applyServer, logout, getRunner]);

  // Save when the page is hidden or closed, and when leaving the trip page.
  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden') getRunner().flush();
    };
    const onPageHide = () => getRunner().flush();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', onPageHide);
      getRunner().flush();
      getRunner().dispose();
    };
  }, [getRunner]);

  // Places the server and the bank did not give: from this session's answers, else resolve.
  useEffect(() => {
    if (status !== 'ready') return;
    const todo = items
      .flatMap((item) => (item.kind === 'place' ? [item.placeId] : []))
      .filter((id) => !places.has(id) && !missing.has(id));
    if (todo.length === 0) return;

    const known: Place[] = [];
    const knownMissing = new Map<string, MissingReason>();
    const ask: string[] = [];
    for (const id of todo) {
      const cached = resolvedThisSession.get(`${tripId}:${id}`);
      if (cached === undefined) ask.push(id);
      else if (typeof cached === 'string') knownMissing.set(id, cached);
      else known.push(cached);
    }
    let cancelled = false;
    // Async so no state is set inside the effect body itself.
    queueMicrotask(() => {
      if (cancelled) return;
      learnPlaces(known);
      if (knownMissing.size > 0) {
        setMissing((current) => new Map([...current, ...knownMissing]));
      }
    });
    // Wait until the bank loaded (it may have these places), unless it takes too long.
    if (ask.length === 0 || !bankSettled) return () => void (cancelled = true);

    const key = (id: string) => `${tripId}:${id}`;
    // Marked while asking, so a re-run of this effect does not ask again meanwhile.
    for (const id of ask) resolvedThisSession.set(key(id), 'failed');
    (async () => {
      for (let i = 0; i < ask.length; i += RESOLVE_BATCH) {
        const batch = ask.slice(i, i + RESOLVE_BATCH);
        const found: Place[] = [];
        const gone = new Map<string, MissingReason>();
        try {
          const { results } = await resolvePlaces(token, tripId, batch);
          const answered = new Set<string>();
          for (const result of results) {
            answered.add(result.placeId);
            if ('place' in result) {
              found.push(result.place);
              resolvedThisSession.set(`${tripId}:${result.placeId}`, result.place);
            } else {
              const outcome = missingOutcome(result);
              gone.set(result.placeId, outcome.reason);
              if (outcome.remember) resolvedThisSession.set(key(result.placeId), outcome.reason);
            }
          }
          for (const id of batch) if (!answered.has(id)) gone.set(id, 'failed');
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) logout();
          for (const id of batch) gone.set(id, 'failed');
        }
        // A failure is for now only: not remembered, so the next load of the schedule asks
        // again. (On this page `missing` already keeps it from being asked in a loop.)
        for (const [id, reason] of gone) {
          if (reason === 'failed') resolvedThisSession.delete(key(id));
        }
        learnPlaces(found);
        if (gone.size > 0) setMissing((current) => new Map([...current, ...gone]));
      }
    })();
    return () => void (cancelled = true);
  }, [status, items, places, missing, bankSettled, token, tripId, learnPlaces, logout]);

  // Do not wait for the bank forever.
  useEffect(() => {
    if (status !== 'ready' || bankSettled) return;
    const timer = setTimeout(() => setBankSettled(true), BANK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [status, bankSettled]);

  const reportBankPlaces = useCallback(
    (list: readonly Place[] | null) => {
      if (list) learnPlaces(list);
      setBankSettled(true);
      setFirstBank((current) => current ?? (list ? usablePlaceCount(list) : 'failed'));
    },
    [learnPlaces],
  );

  const commit = useCallback(
    (next: ScheduleEntry[]) => {
      itemsRef.current = next;
      setItems(next);
      setEditSeq((seq) => seq + 1);
      getRunner().change();
    },
    [getRunner],
  );

  const replaceAll = useCallback(
    async (next: ScheduleEntry[], newPlaces: readonly Place[] = []): Promise<SaveOutcome> => {
      // Unsent edits go out first, so the replace is based on the latest version.
      if (!(await saveNow())) return 'error';
      learnPlaces(newPlaces);
      itemsRef.current = next;
      setItems(next);
      lastOutcomeRef.current = null;
      getRunner().change();
      const saved = await saveNow();
      const outcome = lastOutcomeRef.current as SaveOutcome | null;
      if (outcome === 'conflict') return 'conflict';
      return saved && outcome === 'ok' ? 'ok' : 'error';
    },
    [getRunner, learnPlaces, saveNow],
  );

  // "בנה לי לוז": its state lives here, so the bar (undo / re-roll) and the automatic first
  // build work while the panel is closed. The panel only shows it (BuildSchedule).
  const [build, setBuild] = useState<BuildState>(initialBuildState);
  const buildStateRef = useRef<BuildState>(initialBuildState);
  const buildButtonRef = useRef<HTMLButtonElement | null>(null);
  const buildViewsRef = useRef(0);
  const editSeqRef = useRef(0);
  const autoDecidedRef = useRef(false);
  const buildDispatchRef = useRef<(event: BuildEvent, auto?: boolean) => void>(() => undefined);
  useEffect(() => {
    editSeqRef.current = editSeq;
  }, [editSeq]);

  // The steps, renewed every render so they use the latest replaceAll / notify.
  useEffect(() => {
    buildDispatchRef.current = (event, auto = false) => {
      const previous = buildStateRef.current;
      const { state: next, effect } = buildStep(previous, event);
      buildStateRef.current = next;
      setBuild(next);
      if (effect === 'GENERATE') void generate(previous.built, auto);
      if (effect === 'RESTORE' && previous.bar) void restore(previous.bar.previous);
    };
    const dispatch = (event: BuildEvent) => buildDispatchRef.current(event);

    async function generate(reroll: boolean, auto: boolean) {
      const before = itemsRef.current;
      const editSeqAtStart = editSeqRef.current;
      try {
        const result = await generateSchedule(token, tripId, {
          // A re-roll avoids the places of the schedule it replaces (softly).
          ...(reroll ? { excludePlaceIds: schedulePlaceIds(before) } : {}),
        });
        // The automatic build never replaces anything: the user may have added meanwhile.
        if (
          auto &&
          !canApplyAutoBuild({
            itemCount: itemsRef.current.length,
            editSeqAtStart,
            editSeq: editSeqRef.current,
          })
        ) {
          dispatch({ type: 'AUTO_FAILED' });
          return;
        }
        const outcome = await replaceAll(fromServer(result.items), result.places);
        if (outcome === 'ok') {
          const stats = statsMessage(result.stats);
          const info = auto
            ? stats
              ? `${BUILD_TEXTS.autoBuilt} ${stats}`
              : BUILD_TEXTS.autoBuilt
            : stats;
          dispatch({
            type: 'BUILT',
            previous: before,
            editSeq: editSeqRef.current,
            seed: result.seed,
            info,
          });
          setLiveText(info ? `${BUILD_TEXTS.built}. ${info}` : BUILD_TEXTS.built);
          // Panel closed (phone sheet, collapsed desktop panel): the line as a toast instead.
          if (auto && buildViewsRef.current === 0) notify(BUILD_TEXTS.autoBuilt);
        } else if (auto) {
          dispatch({ type: 'AUTO_FAILED' });
        } else {
          dispatch({
            type: 'BUILD_FAILED',
            kind: outcome === 'conflict' ? 'conflict' : 'save_failed',
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          logout();
          return;
        }
        // The automatic build fails quietly (cap, too few places, Google, network).
        dispatch(
          auto ? { type: 'AUTO_FAILED' } : { type: 'BUILD_FAILED', kind: buildErrorKind(err) },
        );
      }
    }

    async function restore(previous: ScheduleEntry[]) {
      const outcome = await replaceAll(previous);
      if (outcome === 'ok') {
        dispatch({ type: 'UNDONE' });
        setLiveText(BUILD_TEXTS.undone);
        buildButtonRef.current?.focus();
      } else {
        dispatch({
          type: 'UNDO_FAILED',
          kind: outcome === 'conflict' ? 'conflict' : 'save_failed',
        });
      }
    }
  });

  const buildDispatch = useCallback((event: BuildEvent) => buildDispatchRef.current(event), []);
  const registerBuildView = useCallback(() => {
    buildViewsRef.current += 1;
    return () => {
      buildViewsRef.current -= 1;
    };
  }, []);

  // An edit by the user closes the bar (its undo would drop that edit).
  useEffect(() => {
    buildDispatch({ type: 'EDITED', editSeq });
  }, [editSeq, buildDispatch]);

  // A just-created trip: one automatic build, decided once per page load, and only after
  // the bank's first load (warm server cache: no extra Google request, no LLM call).
  useEffect(() => {
    const decision = autoBuildDecision({
      justCreated: autoBuild,
      alreadyDecided: autoDecidedRef.current,
      scheduleStatus: status,
      itemCount: items.length,
      userActed: userHasActed(build, editSeq),
      bank: firstBank,
    });
    if (decision === 'wait') return;
    autoDecidedRef.current = true;
    if (decision === 'build') buildDispatchRef.current({ type: 'CLICK', hasItems: false }, true);
  }, [autoBuild, status, items.length, build, editSeq, firstBank]);

  const dayLabel = useCallback((dayIndex: number) => days[dayIndex]?.label ?? '', [days]);

  const add = useCallback(
    (place: Place, dayIndex: number, index?: number, options?: { quiet?: boolean }) => {
      const result = addItem(itemsRef.current, place.id, dayIndex, days.length, index);
      if (result.error) {
        notify(ERROR_TEXT[result.error]);
        return false;
      }
      learnPlaces([place]);
      commit(result.items);
      if (!options?.quiet) notify(`${place.name} נוסף ל${dayLabel(dayIndex)}`);
      return true;
    },
    [commit, days.length, dayLabel, learnPlaces, notify],
  );

  /** A new block at the end of the open day; the page makes its id (the server keeps it). */
  const addBlock = useCallback(
    (blockType: BlockType, title?: string) => {
      const day = Math.min(activeDay, Math.max(0, days.length - 1));
      const result = addBlockOp(
        itemsRef.current,
        { itemId: crypto.randomUUID(), blockType, title },
        day,
        days.length,
      );
      if (result.error) {
        notify(ERROR_TEXT[result.error]);
        return false;
      }
      commit(result.items);
      const name = blockTitle({ blockType, title: title?.trim() });
      setLiveText(`${name} נוסף ל${dayLabel(day)}`);
      return true;
    },
    [activeDay, commit, dayLabel, days.length, notify],
  );

  const move = useCallback(
    (key: string, dayIndex: number, index?: number) => {
      const result = moveItem(itemsRef.current, key, dayIndex, days.length, index);
      if (result.error) {
        notify(ERROR_TEXT[result.error]);
        return false;
      }
      commit(result.items);
      return true;
    },
    [commit, days.length, notify],
  );

  const remove = useCallback((key: string) => commit(removeItem(itemsRef.current, key)), [commit]);
  const setTime = useCallback(
    (key: string, time: string | undefined) => commit(setTimeOp(itemsRef.current, key, time)),
    [commit],
  );
  const setNote = useCallback(
    (key: string, note: string) => commit(setNoteOp(itemsRef.current, key, note)),
    [commit],
  );
  const setTitle = useCallback(
    (key: string, title: string) => {
      const result = setTitleOp(itemsRef.current, key, title);
      if (result.error) {
        notify(ERROR_TEXT[result.error]);
        return false;
      }
      commit(result.items);
      return true;
    },
    [commit, notify],
  );
  const sortByTime = useCallback(
    (dayIndex: number) => commit(sortDayByTime(itemsRef.current, dayIndex)),
    [commit],
  );

  const setActiveDay = useCallback(
    (dayIndex: number) => setActiveDayState(Math.max(0, Math.min(dayIndex, days.length - 1))),
    [days.length],
  );

  /** A readable name for an entry key (a place's name or a block's title). */
  const nameOf = useCallback(
    (key: string) => {
      const entry = itemsRef.current.find((item) => entryKey(item) === key);
      if (entry?.kind === 'block') return blockTitle(entry);
      if (entry?.kind === 'place') return places.get(entry.placeId)?.name ?? 'המקום';
      return 'הפריט';
    },
    [places],
  );

  // ---- Drag and drop ----

  const sensors = useSensors(
    useSensor(MousePointerSensor, { activationConstraint: { distance: 8 } }),
    // The phone drags with a long press on the entry itself (about 400ms).
    useSensor(TouchSensor, { activationConstraint: { delay: narrow ? 400 : 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragStart({ active }: DragStartEvent) {
    setDragging((active.data.current as DragData | undefined) ?? null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDragging(null);
    const source = active.data.current as DragData | undefined;
    const target = over?.data.current as DropData | undefined;
    if (!source || !target) return;
    const dayIndex = target.kind === 'fab' ? activeDay : target.dayIndex;
    const list = dayItems(itemsRef.current, dayIndex);
    const index =
      target.kind === 'item' ? list.findIndex((item) => entryKey(item) === target.key) : undefined;

    if (source.kind === 'bank') {
      add(source.place, dayIndex, index === -1 ? undefined : index);
      return;
    }
    if (target.kind === 'item' && target.key === source.key) return;
    if (target.kind !== 'item' && source.dayIndex === dayIndex && target.kind !== 'day') return;
    move(source.key, dayIndex, index === -1 ? undefined : index);
    if (dayIndex !== source.dayIndex) {
      const text = `${nameOf(source.key)} הועבר ל${dayLabel(dayIndex)}`;
      if (target.kind === 'day') notify(text);
      else setLiveText(text);
    }
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      const data = active.data.current as DragData | undefined;
      if (!data) return undefined;
      return `התחלתם לגרור את ${data.kind === 'bank' ? data.place.name : nameOf(data.key)}.`;
    },
    onDragOver: ({ over }) => {
      const target = over?.data.current as DropData | undefined;
      if (!target) return 'לא מעל מקום שאפשר לשחרר בו.';
      if (target.kind === 'fab') return 'מעל הלוז.';
      if (target.kind === 'day' || target.kind === 'list')
        return `מעל ${dayLabel(target.dayIndex)}.`;
      const position = dayItems(itemsRef.current, target.dayIndex).findIndex(
        (item) => entryKey(item) === target.key,
      );
      return `מקום ${position + 1} ב${dayLabel(target.dayIndex)}.`;
    },
    // The result (added, moved, or why not) is announced by the live region below.
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => {
      const data = active.data.current as DragData | undefined;
      if (!data) return 'הגרירה בוטלה.';
      const name = data.kind === 'bank' ? data.place.name : nameOf(data.key);
      return `הגרירה בוטלה. ${name} נשאר במקומו.`;
    },
  };

  const value: ScheduleContextValue = {
    status,
    trip,
    reload: () => {
      setStatus('loading');
      setLoadKey((key) => key + 1);
    },
    days,
    timeZone: trip.destinationTimeZone,
    items,
    places,
    missing,
    activeDay: Math.min(activeDay, Math.max(0, days.length - 1)),
    setActiveDay,
    saveStatus,
    retrySave: () => getRunner().flush(),
    droppedCount,
    dismissDropped: () => setDroppedCount(0),
    add,
    addBlock,
    addBlocked: addError(items, Math.min(activeDay, Math.max(0, days.length - 1)), days.length),
    limitText: (error) => ERROR_TEXT[error],
    remove,
    move,
    setTime,
    setNote,
    setTitle,
    sortByTime,
    dayOf: (placeId) =>
      items.find((item) => item.kind === 'place' && item.placeId === placeId)?.dayIndex,
    reportBankPlaces,
    dragging,
    replaceAll,
    editSeq,
    saveNow,
    notify,
    build,
    buildDispatch,
    buildButtonRef,
    registerBuildView,
  };

  const draggedEntry =
    dragging?.kind === 'item' ? items.find((item) => entryKey(item) === dragging.key) : undefined;
  const overlayPlace =
    dragging?.kind === 'bank'
      ? dragging.place
      : draggedEntry?.kind === 'place'
        ? places.get(draggedEntry.placeId)
        : undefined;

  return (
    <ScheduleContext.Provider value={value}>
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: SCREEN_READER_INSTRUCTIONS },
        }}
      >
        {children}
        {createPortal(
          <DragOverlay dropAnimation={reducedMotion ? null : undefined} zIndex={250}>
            {dragging ? (
              <div className="sp-overlay" dir="rtl">
                {overlayPlace && <CategoryDot category={overlayPlace.category} />}
                {draggedEntry?.kind === 'block' && (
                  <span className="sp-block-icon">
                    <BlockIcon type={draggedEntry.blockType} size={14} />
                  </span>
                )}
                <span>
                  {draggedEntry?.kind === 'block'
                    ? blockTitle(draggedEntry)
                    : (overlayPlace?.name ?? 'המקום')}
                </span>
              </div>
            ) : null}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
      <p className="sr-only" role="status" aria-live="polite">
        {liveText}
      </p>
      {toast && !toast.actions && (
        <div key={toast.id} className="sp-toast" dir="rtl" aria-hidden="true">
          {toast.text}
        </div>
      )}
      {toast?.actions && (
        <div key={toast.id} className="sp-toast has-actions" dir="rtl">
          {/* The text is read from the live line above; the buttons are reachable. */}
          <bdi className="sp-toast-text" aria-hidden="true">
            {toast.text}
          </bdi>
          {toast.actions.map((action) => (
            <button
              key={action.label}
              type="button"
              className="sp-toast-action"
              onClick={() => {
                setToast(null);
                action.onClick();
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}
    </ScheduleContext.Provider>
  );
}
