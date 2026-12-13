/**
 * The phone trip page's tab and day in the address (/trips/:id?tab=map&day=3), so back,
 * refresh and sharing keep them. Pure: no React, no router.
 */

export const TRIP_TABS = ['schedule', 'map', 'discover', 'yoni'] as const;
export type TripTab = (typeof TRIP_TABS)[number];

/** The default tab is left out of the address. */
export const DEFAULT_TAB: TripTab = 'schedule';

export const TRIP_TAB_LABELS: Record<TripTab, string> = {
  schedule: 'לוז',
  map: 'מפה',
  discover: 'גלה',
  yoni: 'יוני',
};

function isTripTab(value: string | null): value is TripTab {
  return value !== null && (TRIP_TABS as readonly string[]).includes(value);
}

/**
 * The tab (unknown or missing -> the default) and the day as a 0-based index ("day=3" ->
 * 2), or undefined when missing, not a whole number, or outside the trip's days.
 */
export function parseTripView(search: string, dayCount: number): { tab: TripTab; day?: number } {
  const params = new URLSearchParams(search);
  const tabValue = params.get('tab');
  const tab = isTripTab(tabValue) ? tabValue : DEFAULT_TAB;
  const dayValue = params.get('day');
  const number = dayValue !== null && /^\d+$/.test(dayValue) ? Number(dayValue) : NaN;
  const day = number >= 1 && number <= dayCount ? number - 1 : undefined;
  return day === undefined ? { tab } : { tab, day };
}

/**
 * The search string with this tab and day (0-based in, 1-based in the address). Other
 * parameters stay; the default tab is removed. Returns "" or "?...".
 */
export function tripViewSearch(search: string, view: { tab?: TripTab; day?: number }): string {
  const params = new URLSearchParams(search);
  if (view.tab !== undefined) {
    if (view.tab === DEFAULT_TAB) params.delete('tab');
    else params.set('tab', view.tab);
  }
  if (view.day !== undefined) params.set('day', String(view.day + 1));
  const text = params.toString();
  return text ? `?${text}` : '';
}
