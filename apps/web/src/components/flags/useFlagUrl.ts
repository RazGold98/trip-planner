import { useEffect, useMemo, useState } from 'react';
import { countryCodeFromName } from '../../utils/country';
import { loadFlagUrl } from '../../utils/flags';

/**
 * The flag URL for a country name, or undefined (unknown country, or still loading).
 * The result is tied to the code it was loaded for, so a previous trip's flag never shows.
 */
export function useFlagUrl(countryName: string | undefined): string | undefined {
  const code = useMemo(
    () => (countryName ? countryCodeFromName(countryName) : undefined),
    [countryName],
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
