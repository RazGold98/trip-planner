/** Which sidebar item matches the current address. */
export type NavState = {
  active: 'home' | 'new' | 'trip' | null;
  /** Set on a trip page or its edit page: the sidebar shows a "current trip" link. */
  tripId?: string;
};

/**
 * "/" -> home, "/trips/new" -> new, "/trips/<id>" and "/trips/<id>/edit" -> trip
 * (with its id). Anything else -> no active item.
 */
export function navStateFor(pathname: string): NavState {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { active: 'home' };
  if (path === '/trips/new') return { active: 'new' };
  const trip = /^\/trips\/([^/]+)(?:\/edit)?$/.exec(path);
  if (trip) return { active: 'trip', tripId: decodeURIComponent(trip[1]) };
  return { active: null };
}
