import { useEffect, useRef, useState } from 'react';

/**
 * Whether a sticky bar is stuck at the top: true once the empty marker placed right
 * before it has scrolled above the screen. `enabled` false: never stuck, no observer.
 */
export function useStuck(enabled: boolean) {
  const sentinelRef = useRef<HTMLSpanElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!enabled || !sentinel || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setStuck(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [enabled]);

  return { sentinelRef, stuck: enabled && stuck };
}
