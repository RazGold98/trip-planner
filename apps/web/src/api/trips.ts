import type { DestinationBody } from '../utils/destination-form';
import { apiRequest } from './request';

/** A trip as the API returns it: a MongoDB document, so the id is `_id` and dates are ISO strings. */
export type Trip = {
  _id: string;
  userId: string;
  destinationCity: string;
  destinationCountry: string;
  /**
   * The city picked in the destination search (missing on old and free-text trips).
   * destinationCity / destinationCountry then hold its Hebrew names. The coordinates
   * disappear after 25 days (Google caching terms).
   */
  destinationPlaceId?: string;
  destinationCityHe?: string;
  destinationCityEn?: string;
  destinationCountryHe?: string;
  destinationCountryEn?: string;
  destinationCountryCode?: string;
  destinationLat?: number;
  destinationLng?: number;
  hotelName: string;
  hotelAddress?: string;
  /** Google place id of the hotel the user picked. Coordinates are not part of a trip. */
  googlePlaceId?: string;
  startDate: string;
  endDate: string;
  purposes: string[];
  interests: string[];
  notes?: string;
  /** Optional landing time on the first day ("HH:mm"). */
  arrivalTime?: string;
  /** Optional flight-home time on the last day ("HH:mm"). */
  departureTime?: string;
  /** The destination's IANA zone, computed by the server (missing on old trips). */
  destinationTimeZone?: string;
  createdAt: string;
};

/** Body for POST /trips. Dates are ISO strings such as "2026-12-01". */
export type CreateTripBody = DestinationBody & {
  hotelName: string;
  hotelAddress?: string;
  /** From the hotel picked in the autocomplete. Send lat and lng together with it. */
  googlePlaceId?: string;
  lat?: number;
  lng?: number;
  startDate: string;
  endDate: string;
  purposes: string[];
  interests: string[];
  notes?: string;
  arrivalTime?: string;
  departureTime?: string;
};

/**
 * Body for PATCH /trips/:id: any CreateTripBody fields. For hotelAddress, googlePlaceId,
 * notes, arrivalTime and departureTime, an empty string removes the stored value.
 * A destinationCity sent without destinationPlaceId removes the canonical destination.
 */
export type UpdateTripBody = Partial<CreateTripBody>;

export type TripOptions = { purposes: string[]; interests: string[] };

export type Place = {
  id: string;
  name: string;
  category: string;
  /** Cuisine group (e.g. 'sushi') for category 'restaurants'; missing otherwise. */
  subcategory?: string;
  lat: number;
  lng: number;
  address?: string;
  distanceMeters: number;
  /** Google rating (1-5); only when the server requests ratings. */
  rating?: number;
  /** How many Google ratings `rating` is based on. */
  userRatingCount?: number;
  openingHours?: string[];
  source: string;
  verified: boolean;
  /** true when the trip's personalized search plan found this place. */
  personalized?: boolean;
  /** Short Hebrew description (the always-true template text from the server). */
  description?: string;
  descriptionSource?: 'template';
  /** Added by the user from the bank's search box. */
  custom?: boolean;
  /** A custom place whose details are not available right now (neutral name, no distance). */
  nameUnavailable?: boolean;
};

/** One description from POST /trips/:id/places/descriptions. */
export type PlaceDescription = { text: string; source: 'ai' | 'template' };

export type PlacesQuery = {
  radiusMeters?: number;
  limit?: number;
  /** Only the extra restaurant-cuisine searches (asked when the restaurants chip opens). */
  cuisines?: boolean;
};

type Extra = { signal?: AbortSignal };

export function listTrips(token: string, { signal }: Extra = {}): Promise<Trip[]> {
  return apiRequest<Trip[]>('/trips', { token, signal });
}

export function getTrip(token: string, id: string, { signal }: Extra = {}): Promise<Trip> {
  return apiRequest<Trip>(`/trips/${encodeURIComponent(id)}`, { token, signal });
}

export function createTrip(token: string, body: CreateTripBody): Promise<Trip> {
  return apiRequest<Trip>('/trips', { token, method: 'POST', body });
}

export function updateTrip(token: string, id: string, body: UpdateTripBody): Promise<Trip> {
  return apiRequest<Trip>(`/trips/${encodeURIComponent(id)}`, { token, method: 'PATCH', body });
}

/** Deletes the trip (and its stored location). The API answers 204 with no body. */
export function deleteTrip(token: string, id: string): Promise<void> {
  return apiRequest<void>(`/trips/${encodeURIComponent(id)}`, { token, method: 'DELETE' });
}

export function getTripOptions(token: string, { signal }: Extra = {}): Promise<TripOptions> {
  return apiRequest<TripOptions>('/trips/options', { token, signal });
}

/** How many places the server hid because they failed verification (numbers only). */
export type FilteredOutSummary = {
  total: number;
  byReason: {
    closedPermanently: number;
    closedTemporarily: number;
    unknown: number;
    missingData: number;
  };
};

/**
 * GET /trips/:id/places: verified places only, the count of hidden ones, and the hotel's
 * position (`origin`, for the day map).
 */
export type TripPlacesResponse = {
  places: Place[];
  filteredOut: FilteredOutSummary;
  origin?: { lat: number; lng: number };
};

export function getTripPlaces(
  token: string,
  id: string,
  { radiusMeters, limit, cuisines }: PlacesQuery = {},
  { signal }: Extra = {},
): Promise<TripPlacesResponse> {
  const params = new URLSearchParams();
  if (radiusMeters !== undefined) params.set('radiusMeters', String(radiusMeters));
  if (limit !== undefined) params.set('limit', String(limit));
  if (cuisines) params.set('cuisines', 'true');
  const query = params.size > 0 ? `?${params.toString()}` : '';
  return apiRequest<TripPlacesResponse>(`/trips/${encodeURIComponent(id)}/places${query}`, {
    token,
    signal,
  });
}

/**
 * Checked AI descriptions for some of the trip's places (at most 40 ids). The server
 * only describes places it just sent for this trip; others are skipped.
 */
export function getPlaceDescriptions(
  token: string,
  tripId: string,
  placeIds: string[],
  { signal }: Extra = {},
): Promise<{ descriptions: Record<string, PlaceDescription> }> {
  return apiRequest(`/trips/${encodeURIComponent(tripId)}/places/descriptions`, {
    token,
    method: 'POST',
    body: { placeIds },
    signal,
  });
}

/** One row of the bank's search box (GET /trips/:id/places/search). */
export type PlaceSearchResult = {
  placeId: string;
  name: string;
  /** Missing when the place fits no bank category (then it cannot be added). */
  category?: string;
  subcategory?: string;
  distanceMeters: number;
  rating?: number;
  address?: string;
  status: 'OPERATIONAL' | 'CLOSED_PERMANENTLY' | 'CLOSED_TEMPORARILY' | 'STATUS_UNKNOWN';
  operational: boolean;
  addable: boolean;
  reason?: 'NOT_OPERATIONAL' | 'NO_CATEGORY';
  /** Already in the trip's bank (found by its searches, or added before). */
  inBank: boolean;
};

export type PlaceSearchResponse = { results: PlaceSearchResult[]; hidden: number };

/** Up to 5 places matching `q` near the hotel. 503: the daily limit; 429: too many searches. */
export function searchPlaces(
  token: string,
  tripId: string,
  q: string,
  { signal }: Extra = {},
): Promise<PlaceSearchResponse> {
  const params = new URLSearchParams({ q });
  return apiRequest<PlaceSearchResponse>(
    `/trips/${encodeURIComponent(tripId)}/places/search?${params.toString()}`,
    { token, signal },
  );
}

export type AddCustomPlaceResponse =
  { status: 'added'; place: Place } | { status: 'already_added' } | { status: 'already_in_bank' };

/** Adds a place the search just returned (the server accepts only those). */
export function addCustomPlace(
  token: string,
  tripId: string,
  placeId: string,
): Promise<AddCustomPlaceResponse> {
  return apiRequest<AddCustomPlaceResponse>(`/trips/${encodeURIComponent(tripId)}/custom-places`, {
    token,
    method: 'POST',
    body: { placeId },
  });
}

/** Removes an added place; a schedule item with it stays (`usedInSchedule`). */
export function removeCustomPlace(
  token: string,
  tripId: string,
  placeId: string,
): Promise<{ removed: boolean; usedInSchedule: boolean }> {
  return apiRequest(
    `/trips/${encodeURIComponent(tripId)}/custom-places/${encodeURIComponent(placeId)}`,
    { token, method: 'DELETE' },
  );
}
