import { useEffect, useMemo, useState } from 'react';
import { countryCodeForTrip, type TripPlace } from '../../utils/country';
import { loadFlagUrl } from '../../utils/flags';

/**
 * The flag URL for a trip's country, or undefined (unknown country, or still loading).
 * The country comes from destinationCountry, else the end of the hotel address or city.
 * The result is tied to the code it was loaded for, so a previous trip's flag never shows.
 */
export function useFlagUrl({
  destinationCountry,
  destinationCity,
  hotelAddress,
}: TripPlace): string | undefined {
  const code = useMemo(
    () => countryCodeForTrip({ destinationCountry, destinationCity, hotelAddress }),
    [destinationCountry, destinationCity, hotelAddress],
  );
  const [loaded, setLoaded] = useState<{ code: string; url: string | undefined }>();

  useEffect(() => {
    if (!code) return;
    let active = true;
    loadFlagUrl(code)
      .then((url) => {
        if (active) setLoaded({ code, url });
      })
      .catch(() => {
        // Decorative only: no flag on failure.
      });
    return () => {
      active = false;
    };
  }, [code]);

  return loaded && loaded.code === code ? loaded.url : undefined;
}
