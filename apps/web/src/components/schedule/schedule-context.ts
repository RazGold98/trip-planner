import { createContext, type RefObject, useContext } from 'react';
import type { Place, Trip } from '../../api/trips';
import type { BlockType } from '../../utils/blocks';
import type { BuildEvent, BuildState } from '../../utils/build-schedule';
import type { ScheduleEntry, ScheduleError } from '../../utils/schedule';
import type { TripDay } from '../../utils/trip-days';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

/** How a save went: saved, replaced by a newer plan from the server (409), or failed. */
export type SaveOutcome = 'ok' | 'conflict' | 'error';

/** Why a scheduled place has no card data: closed on Google, or it could not be loaded. */
export type MissingReason = 'unavailable' | 'failed';

/**
 * What a drag carries (ids: "bank:<placeId>" / "item:<key>"). `key` is the schedule
 * entry's key ("place:<placeId>" or "block:<itemId>").
 */
export type DragData =
  { kind: 'bank'; placeId: string; place: Place } | { kind: 'item'; key: string; dayIndex: number };

/** Where it can be dropped (ids: "day:<i>", "list:<i>", "item:<key>", "fab"). */
export type DropData =
  | { kind: 'day'; dayIndex: number }
  | { kind: 'list'; dayIndex: number }
  | { kind: 'item'; key: string; dayIndex: number }
  | { kind: 'fab' };

/** A button in the toast; pressing it also closes the toast. */
export type ToastAction = { label: string; onClick: () => void };

export type ScheduleContextValue = {
  /** The schedule loaded from the server (actions are off until then). */
  status: 'loading' | 'ready' | 'error';
  reload: () => void;
  /** The trip itself (for its destination photo in the day overview). */
  trip: Trip;
  days: TripDay[];
  /** The trip's IANA zone from the server (missing on old trips). */
  timeZone?: string;
  items: ScheduleEntry[];
  /** Card data for scheduled (and bank) places, by place id. */
  places: ReadonlyMap<string, Place>;
  missing: ReadonlyMap<string, MissingReason>;
  activeDay: number;
  setActiveDay: (dayIndex: number) => void;
  saveStatus: SaveStatus;
  retrySave: () => void;
  /** Items removed because their days left the trip (shown once). */
  droppedCount: number;
  dismissDropped: () => void;
  /** Adds a place; quiet: no "נוסף" toast (the caller shows its own). Errors always show. */
  add: (place: Place, dayIndex: number, index?: number, options?: { quiet?: boolean }) => boolean;
  /** Adds a block at the end of the open day (CUSTOM needs a title). */
  addBlock: (blockType: BlockType, title?: string) => boolean;
  /** Why the open day takes nothing more (or undefined). */
  addBlocked: ScheduleError | undefined;
  /** The calm message for that reason. */
  limitText: (error: ScheduleError) => string;
  /** The entry functions take the entry key ("place:<id>" / "block:<itemId>"). */
  remove: (key: string) => void;
  /** False when it could not move (a full day: the toast says why). */
  move: (key: string, dayIndex: number, index?: number) => boolean;
  setTime: (key: string, time: string | undefined) => void;
  setNote: (key: string, note: string) => void;
  setTitle: (key: string, title: string) => boolean;
  sortByTime: (dayIndex: number) => void;
  dayOf: (placeId: string) => number | undefined;
  /** The attractions bank tells the schedule which places it loaded. */
  reportBankPlaces: (places: readonly Place[] | null) => void;
  /** What is being dragged now (for highlights). */
  dragging: DragData | null;
  /**
   * Replaces the whole schedule ("בנה לי לוז", its undo and re-roll) and saves it now
   * through the normal save (PUT with the version check). Unsent edits are saved first.
   */
  replaceAll: (items: ScheduleEntry[], places?: readonly Place[]) => Promise<SaveOutcome>;
  /** +1 on every edit by the user (not on loads, saves or replaceAll). */
  editSeq: number;
  /** Saves unsent changes now; true when everything is saved. */
  saveNow: () => Promise<boolean>;
  /**
   * A short message as a toast (also read by screen readers). With actions ("שנה מיקום",
   * "בטל") it stays 5 seconds and its buttons can be pressed.
   */
  notify: (text: string, actions?: readonly ToastAction[]) => void;
  /**
   * "בנה לי לוז" (button, confirmation, undo / re-roll bar). Kept here, not in the panel, so
   * it lives on while the panel is closed (the phone sheet, the collapsed desktop panel).
   */
  build: BuildState;
  buildDispatch: (event: BuildEvent) => void;
  /** The build button, focused again after an undo. */
  buildButtonRef: RefObject<HTMLButtonElement | null>;
  /** The build controls are on screen while registered (returns the unregister). */
  registerBuildView: () => () => void;
};

export const ScheduleContext = createContext<ScheduleContextValue | null>(null);

export function useSchedule(): ScheduleContextValue {
  const value = useContext(ScheduleContext);
  if (!value) throw new Error('useSchedule must be used inside <ScheduleProvider>');
  return value;
}
