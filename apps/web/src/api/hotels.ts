import { hotelSearchQuery, type LatLng } from '../utils/hotel-search';
import { apiRequest } from './request';

export type { LatLng };

/** One hotel suggestion: name = Google's main text, address = its secondary text. */
export type HotelSuggestion = { placeId: string; name: string; address: string };

/** Coordinates of a picked hotel (Place Details, Essentials fields only). */
export type HotelDetails = { placeId: string; address: string; lat: number; lng: number };

/**
 * Up to 5 hotels matching `input`. All calls of one search share `sessionToken`.
 * With `near` (the destination center) only hotels around it are suggested.
 */
export function searchHotels(
  token: string,
  input: string,
  sessionToken: string,
  signal?: AbortSignal,
  near?: LatLng | null,
): Promise<HotelSuggestion[]> {
  return apiRequest<HotelSuggestion[]>(
    `/places/hotels/autocomplete?${hotelSearchQuery(input, sessionToken, near)}`,
    {
      token,
      signal,
    },
  );
}

/** Details of the picked hotel. Ends the session: use a new token for the next search. */
export function getHotelDetails(
  token: string,
  placeId: string,
  sessionToken: string,
  signal?: AbortSignal,
): Promise<HotelDetails> {
  const params = new URLSearchParams({ sessionToken, lang: 'he' });
  return apiRequest<HotelDetails>(
    `/places/hotels/${encodeURIComponent(placeId)}?${params.toString()}`,
    { token, signal },
  );
}
