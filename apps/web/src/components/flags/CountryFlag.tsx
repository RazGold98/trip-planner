import { useState } from 'react';
import type { TripPlace } from '../../utils/country';
import { useFlagUrl } from './useFlagUrl';
import './CountryFlag.css';

/** A small rounded flag (24x18) for a trip card. Nothing when no flag is found. */
export function FlagChip({ trip }: { trip: TripPlace }) {
  const url = useFlagUrl(trip);
  if (!url) return null;
  return <img className="flag-chip" src={url} alt="" aria-hidden="true" width={24} height={18} />;
}

/**
 * A large flag on the visual side of the trip hero, waving gently behind the title.
 * Decorative only; nothing when no flag is found. It fades in once the image has loaded.
 */
export function FlagBackdrop({ trip }: { trip: TripPlace }) {
  const url = useFlagUrl(trip);
  const [loadedUrl, setLoadedUrl] = useState<string>();
  if (!url) return null;
  return (
    <div className="flag-backdrop" aria-hidden="true">
      <span className={`flag-backdrop-flag${loadedUrl === url ? ' is-loaded' : ''}`}>
        <img className="flag-backdrop-img" src={url} alt="" onLoad={() => setLoadedUrl(url)} />
      </span>
    </div>
  );
}
