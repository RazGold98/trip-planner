import { createContext, useContext } from 'react';
import type { Place } from '../../api/trips';
import type { ScheduleEntry } from '../../utils/schedule';
import type { TripDay } from '../../utils/trip-days';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'failed';

/** Why a scheduled place has no card data: closed on Google, or it could not be loaded. */
export type MissingReason = 'unavailable' | 'failed';

/** What a drag carries (ids: "bank:<placeId>" / "item:<placeId>"). */
export type DragData =
  | { kind: 'bank'; placeId: string; place: Place }
  | { kind: 'item'; placeId: string; dayIndex: number };

/** Where it can be dropped (ids: "day:<i>", "list:<i>", "item:<placeId>", "fab"). */
export type DropData =
  | { kind: 'day'; dayIndex: number }
  | { kind: 'list'; dayIndex: number }
  | { kind: 'item'; placeId: string; dayIndex: number }
  | { kind: 'fab' };

export type ScheduleContextValue = {
  /** The schedule loaded from the server (actions are off until then). */
  status: 'loading' | 'ready' | 'error';
  reload: () => void;
  days: TripDay[];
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
  add: (place: Place, dayIndex: number, index?: number) => boolean;
  remove: (placeId: string) => void;
  move: (placeId: string, dayIndex: number, index?: number) => void;
  setTime: (placeId: string, time: string | undefined) => void;
  setNote: (placeId: string, note: string) => void;
  sortByTime: (dayIndex: number) => void;
  dayOf: (placeId: string) => number | undefined;
  /** The attractions bank tells the schedule which places it loaded. */
  reportBankPlaces: (places: readonly Place[] | null) => void;
  /** What is being dragged now (for highlights). */
  dragging: DragData | null;
};

export const ScheduleContext = createContext<ScheduleContextValue | null>(null);

export function useSchedule(): ScheduleContextValue {
  const value = useContext(ScheduleContext);
  if (!value) throw new Error('useSchedule must be used inside <ScheduleProvider>');
  return value;
}
