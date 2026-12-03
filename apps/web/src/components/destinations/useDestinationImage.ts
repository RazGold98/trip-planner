import { useEffect, useState } from 'react';
import { type DestinationImage, getDestinationImage } from '../../api/destinations';
import { useAuth } from '../../auth/useAuth';

type Destination = { destinationCity: string; destinationCountry: string };

/**
 * The trip's destination photo, or undefined (none, still loading, or not enabled).
 * Fetched once per destination per session; errors stay silent. A response for a
 * previous destination is ignored. `enabled` lets cards wait until they are visible.
 */
export function useDestinationImage(
  { destinationCity, destinationCountry }: Destination,
  enabled = true,
): DestinationImage | undefined {
  const { token } = useAuth();
  const destination = `${destinationCity}|${destinationCountry}`;
  const [loaded, setLoaded] = useState<{ destination: string; image: DestinationImage | null }>();

  useEffect(() => {
    if (!enabled || !token) return;
    let active = true;
    void getDestinationImage(token, destinationCity, destinationCountry).then((image) => {
      if (active) setLoaded({ destination, image });
    });
    return () => {
      active = false;
    };
  }, [enabled, token, destination, destinationCity, destinationCountry]);

  return loaded && loaded.destination === destination ? (loaded.image ?? undefined) : undefined;
}
