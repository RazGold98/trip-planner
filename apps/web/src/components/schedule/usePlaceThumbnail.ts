import { type RefObject, useEffect, useState } from 'react';
import { placeThumbnails } from '../../api/place-details';
import { useAuth } from '../../auth/useAuth';
import type { Thumbnail } from '../../utils/place-thumbnails';

/**
 * The place's thumbnail, asked for only when its row comes near the screen (once per
 * place for a few minutes; nothing when the server has the feature off). undefined
 * until there is one.
 */
export function usePlaceThumbnail(
  tripId: string,
  placeId: string | undefined,
  rowRef: RefObject<HTMLElement | null>,
): Thumbnail | undefined {
  const { token } = useAuth();
  const [thumbnail, setThumbnail] = useState<{ placeId: string; value: Thumbnail | null }>();

  useEffect(() => {
    const row = rowRef.current;
    if (!placeId || !token || !row) return;
    let active = true;
    const load = () =>
      placeThumbnails.get(token, tripId, placeId).then((value) => {
        if (active) setThumbnail({ placeId, value });
      });
    if (
      placeThumbnails.peek(tripId, placeId) !== undefined ||
      typeof IntersectionObserver === 'undefined'
    ) {
      void load();
      return () => {
        active = false;
      };
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void load();
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(row);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [token, tripId, placeId, rowRef]);

  return thumbnail && thumbnail.placeId === placeId ? (thumbnail.value ?? undefined) : undefined;
}
