import { apiRequest } from './request';

/** A trip as the API returns it: a MongoDB document, so the id is `_id` and dates are ISO strings. */
export type Trip = {
  _id: string;
  userId: string;
  destinationCity: string;
  destinationCountry: string;
  hotelName: string;
  hotelAddress?: string;
  /** Google place id of the hotel the user picked. Coordinates are not part of a trip. */
  googlePlaceId?: string;
  startDate: string;
  endDate: string;
  purposes: string[];
  interests: string[];
  notes?: string;
  createdAt: string;
};

/** Body for POST /trips. Dates are ISO strings such as "2026-12-01". */
export type CreateTripBody = {
  destinationCity: string;
  destinationCountry: string;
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
};

export type TripOptions = { purposes: string[]; interests: string[] };

export type Place = {
  id: string;
  name: string;
  category: string;
  lat: number;
  lng: number;
  address?: string;
  distanceMeters: number;
  rating?: number;
  openingHours?: string[];
  source: string;
  verified: boolean;
};

export type PlacesQuery = { radiusMeters?: number; limit?: number };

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

export function getTripOptions(token: string, { signal }: Extra = {}): Promise<TripOptions> {
  return apiRequest<TripOptions>('/trips/options', { token, signal });
}

export function getTripPlaces(
  token: string,
  id: string,
  { radiusMeters, limit }: PlacesQuery = {},
  { signal }: Extra = {},
): Promise<Place[]> {
  const params = new URLSearchParams();
  if (radiusMeters !== undefined) params.set('radiusMeters', String(radiusMeters));
  if (limit !== undefined) params.set('limit', String(limit));
  const query = params.size > 0 ? `?${params.toString()}` : '';
  return apiRequest<Place[]>(`/trips/${encodeURIComponent(id)}/places${query}`, { token, signal });
}
