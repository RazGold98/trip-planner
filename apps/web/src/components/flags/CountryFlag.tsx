import type { TripPlace } from '../../utils/country';
import { useFlagUrl } from './useFlagUrl';
import './CountryFlag.css';

/** A small rounded flag (24x18) for a trip card. Nothing when no flag is found. */
export function FlagChip({ trip }: { trip: TripPlace }) {
  const url = useFlagUrl(trip);
  if (!url) return null;
  return <img className="flag-chip" src={url} alt="" aria-hidden="true" width={24} height={18} />;
}
