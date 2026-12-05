import { useCallback, useSyncExternalStore } from 'react';

/** true while the CSS media query matches (updates on resize). */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export const NARROW_QUERY = '(max-width: 1100px)';
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
