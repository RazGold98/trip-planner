import { createContext, useContext } from 'react';

/**
 * The phone trip page's shared sheets (one of each, whatever tab opened it): a stop's
 * actions. Null on the desktop page, where the schedule panel keeps its own.
 */
export type TripSheets = {
  /** Opens the actions of a schedule entry; focus goes back to the trigger. */
  openActions: (key: string, trigger: HTMLButtonElement) => void;
};

export const TripSheetsContext = createContext<TripSheets | null>(null);

export function useTripSheets(): TripSheets | null {
  return useContext(TripSheetsContext);
}
