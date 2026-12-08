/** What GET /destinations/image accepts (all but city optional). */
export type DestinationImageParams = {
  city: string;
  country?: string;
  cityEn?: string;
  countryEn?: string;
  lat?: number;
  lng?: number;
  tripId?: string;
};

/** The trip fields the photo lookup can use. */
export type TripForImage = {
  _id?: string;
  destinationCity: string;
  destinationCountry: string;
  destinationCityHe?: string;
  destinationCountryHe?: string;
  destinationCityEn?: string;
  destinationCountryEn?: string;
  destinationLat?: number;
  destinationLng?: number;
  hotelAddress?: string;
};

const MAX_FIELD = 100;
const CONTROL = /[\p{Cc}\p{Cf}]/gu;
const LATIN = /^[\p{Script=Latin}\p{M}\s.'’-]+$/u;
const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** Trimmed, control characters removed, at most 100 characters; undefined when empty. */
function text(value: string | undefined): string | undefined {
  const clean = value?.replace(CONTROL, '').trim().replace(/\s+/g, ' ');
  return clean ? clean.slice(0, MAX_FIELD) : undefined;
}

/**
 * The Latin city name in an English hotel address, from stored data only (no request):
 * "Av. Atlântica 1702 - Copacabana, Rio de Janeiro - RJ, 22021-001, Brazil" -> "Rio de Janeiro".
 * Drops the country (last part), postcodes, " - XX" state suffixes and house numbers, and
 * takes the last part left that is all Latin letters. undefined when there is none (often:
 * Hebrew addresses).
 */
export function latinCityFromAddress(address: string | undefined): string | undefined {
  if (!address) return undefined;
  const parts = address
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return undefined;
  const candidates = parts
    .slice(0, -1)
    .map((part) =>
      part
        .replace(/\s+-\s+[A-Z]{2,3}$/, '') // "Rio de Janeiro - RJ"
        .replace(/\b\d[\d\s-]*\b/g, ' ') // postcodes, house numbers
        .replace(/\s+[A-Z]{2}$/, '') // "Roma RM"
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((part) => part.length >= 2 && LATIN.test(part));
  return text(candidates[candidates.length - 1]);
}

/** Coordinates only as a finite, in-range pair. */
function pair(
  lat: number | undefined,
  lng: number | undefined,
): { lat: number; lng: number } | undefined {
  if (typeof lat !== 'number' || typeof lng !== 'number') return undefined;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined;
  return { lat, lng };
}

/**
 * The photo request for a trip: the shown names, the English city (canonical, else
 * from the hotel's English address), the canonical coordinates, and the trip id (the
 * server then uses the trip's stored coordinates when there are none here).
 * null when the city is missing.
 */
export function destinationImageParams(trip: TripForImage): DestinationImageParams | null {
  const city = text(trip.destinationCityHe || trip.destinationCity);
  if (!city) return null;
  const params: DestinationImageParams = { city };
  const country = text(trip.destinationCountryHe || trip.destinationCountry);
  if (country) params.country = country;
  const cityEn = text(trip.destinationCityEn) ?? latinCityFromAddress(trip.hotelAddress);
  if (cityEn && cityEn.toLowerCase() !== city.toLowerCase()) params.cityEn = cityEn;
  const countryEn = text(trip.destinationCountryEn);
  if (countryEn) params.countryEn = countryEn;
  const coordinates = pair(trip.destinationLat, trip.destinationLng);
  if (coordinates) Object.assign(params, coordinates);
  if (trip._id && OBJECT_ID.test(trip._id)) params.tripId = trip._id;
  return params;
}

/** Query string for GET /destinations/image, in a fixed order. */
export function destinationImageQuery(params: DestinationImageParams): string {
  const query = new URLSearchParams({ city: params.city });
  if (params.country) query.set('country', params.country);
  if (params.cityEn) query.set('cityEn', params.cityEn);
  if (params.countryEn) query.set('countryEn', params.countryEn);
  if (params.lat !== undefined && params.lng !== undefined) {
    query.set('lat', String(params.lat));
    query.set('lng', String(params.lng));
  }
  if (params.tripId) query.set('tripId', params.tripId);
  return query.toString();
}
