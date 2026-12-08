import { useEffect, useMemo, useState } from 'react';
import { type DestinationImage, getDestinationImage } from '../../api/destinations';
import { useAuth } from '../../auth/useAuth';
import {
  destinationImageParams,
  destinationImageQuery,
  type TripForImage,
} from '../../utils/destination-image';

/**
 * The trip's destination photo, or undefined (none, still loading, or not enabled).
 * The request carries the fallback extras (English name, coordinates, trip id: see
 * destination-image.ts). Fetched once per destination per session; errors stay silent.
 * A response for a previous destination is ignored. `enabled` lets cards wait until
 * they are visible.
 */
export function useDestinationImage(
  trip: TripForImage,
  enabled = true,
): DestinationImage | undefined {
  const { token } = useAuth();
  const params = destinationImageParams(trip);
  const destination = params ? destinationImageQuery(params) : '';
  // Stable while the request is the same (the trip object may be new on every render).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const request = useMemo(() => (destination ? params : null), [destination]);
  const [loaded, setLoaded] = useState<{ destination: string; image: DestinationImage | null }>();

  useEffect(() => {
    if (!enabled || !token || !request) return;
    let active = true;
    void getDestinationImage(token, request).then((image) => {
      if (active) setLoaded({ destination, image });
    });
    return () => {
      active = false;
    };
  }, [enabled, token, destination, request]);

  return loaded && loaded.destination === destination ? (loaded.image ?? undefined) : undefined;
}
