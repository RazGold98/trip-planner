import { useState } from 'react';
import type { TripForImage } from '../../utils/destination-image';
import { PhotoCredit } from '../destinations/DestinationPhoto';
import { useDestinationImage } from '../destinations/useDestinationImage';
import { MapPinIcon } from '../icons/Icons';

/**
 * The chosen city above the question, from step 2 on: a small photo (Wikimedia, through our
 * server, with its credit) or a pin icon when there is none, and the city name. One low row,
 * so it does not push the step down; complete without a photo too.
 */
export function WizardDestination({ trip }: { trip: TripForImage }) {
  const image = useDestinationImage(trip);
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const city = trip.destinationCityHe || trip.destinationCity;
  const country = trip.destinationCountryHe || trip.destinationCountry;

  return (
    <div className="wizard-dest">
      <span className="wizard-dest-thumb" aria-hidden="true">
        {image ? (
          <img
            className={loadedUrl === image.url ? 'is-loaded' : undefined}
            src={image.url}
            alt=""
            width={56}
            height={56}
            decoding="async"
            onLoad={() => setLoadedUrl(image.url)}
          />
        ) : (
          <MapPinIcon size={22} />
        )}
      </span>
      <span className="wizard-dest-text">
        <span className="wizard-dest-city">
          <bdi>{city}</bdi>
          {country && (
            <span className="wizard-dest-country">
              , <bdi>{country}</bdi>
            </span>
          )}
        </span>
        {image && <PhotoCredit image={image} />}
      </span>
    </div>
  );
}
