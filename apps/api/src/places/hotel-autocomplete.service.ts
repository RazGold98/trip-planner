import { Injectable } from '@nestjs/common';
import { offsetMeters } from './geo';
import { GoogleApiClient } from './google-api.client';

export const AUTOCOMPLETE_URL = 'https://places.googleapis.com/v1/places:autocomplete';
export const PLACE_DETAILS_URL = 'https://places.googleapis.com/v1/places';

/**
 * includedPrimaryTypes matches the place's PRIMARY type only, and many hotels have
 * 'hotel' (not 'lodging') as their primary type, so send the common lodging types.
 * Google allows at most 5 values (Table A, "Lodging").
 */
export const HOTEL_PRIMARY_TYPES = ['hotel', 'lodging', 'resort_hotel', 'guest_house', 'hostel'];

export const MAX_HOTEL_SUGGESTIONS = 5;

/** Response fields we read from autocomplete. Does not change billing; keeps the payload small. */
export const AUTOCOMPLETE_FIELD_MASK =
  'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat,' +
  'suggestions.placePrediction.distanceMeters';

/** Half the side of the search rectangle around the destination center. */
export const HOTEL_AREA_HALF_SIDE_METERS = 30_000;

/**
 * Suggestions farther than this from the destination center are dropped. A little more than
 * the rectangle's half side, so hotels near its edges stay; its corners (~42 km) do not.
 */
export const HOTEL_MAX_DISTANCE_METERS = 40_000;

/**
 * Essentials-tier fields only. displayName is a Pro field and would bill the whole
 * session at Enterprise + Atmosphere, so the hotel name comes from the suggestion.
 */
export const HOTEL_DETAILS_FIELD_MASK = 'id,formattedAddress,location';

/** For refreshing a stored trip location: the cheapest mask that still has coordinates. */
export const HOTEL_LOCATION_FIELD_MASK = 'id,location';

export const DEFAULT_HOTEL_LANGUAGE = 'en';

export type HotelSuggestion = { placeId: string; name: string; address: string };
export type HotelDetails = { placeId: string; address: string; lat: number; lng: number };
export type LatLng = { lat: number; lng: number };

type AutocompleteResponse = {
  suggestions?: {
    placePrediction?: {
      placeId?: string;
      structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
      /** Straight-line distance from `origin`. Google leaves it out when it is 0. */
      distanceMeters?: number;
    };
  }[];
};

type PlaceDetailsResponse = {
  id?: string;
  formattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
};

/**
 * Hotel search for the trip form, via Places API (New): Autocomplete (New) and
 * Place Details (New). All calls go through GoogleApiClient (daily cap, key never logged).
 * Nothing returned here is stored by this service.
 */
@Injectable()
export class HotelAutocompleteService {
  constructor(private readonly google: GoogleApiClient) {}

  /**
   * Up to 5 lodging suggestions for the typed text. Part of the session `sessionToken`.
   * With `near` (the trip's destination center) only hotels around it are suggested.
   */
  async autocompleteHotels(
    input: string,
    sessionToken: string,
    languageCode = DEFAULT_HOTEL_LANGUAGE,
    near?: LatLng,
  ): Promise<HotelSuggestion[]> {
    const data = await this.google.request<AutocompleteResponse>({
      label: 'places:autocomplete',
      url: AUTOCOMPLETE_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: AUTOCOMPLETE_FIELD_MASK,
      body: hotelAutocompleteBody(input, sessionToken, languageCode, near),
    });

    const suggestions: HotelSuggestion[] = [];
    for (const suggestion of data.suggestions ?? []) {
      const prediction = suggestion.placePrediction;
      const placeId = prediction?.placeId;
      const name = prediction?.structuredFormat?.mainText?.text;
      if (!placeId || !name) continue;
      if (near && !isNearDestination(prediction.distanceMeters)) continue;
      suggestions.push({
        placeId,
        name,
        // Google may omit secondaryText.
        address: prediction.structuredFormat?.secondaryText?.text ?? '',
      });
    }
    return suggestions.slice(0, MAX_HOTEL_SUGGESTIONS);
  }

  /**
   * Coordinates and address of the picked hotel. Ends the autocomplete session.
   * Returns null when Google sends no usable location.
   */
  async getHotelDetails(
    placeId: string,
    sessionToken: string,
    languageCode = DEFAULT_HOTEL_LANGUAGE,
  ): Promise<HotelDetails | null> {
    const data = await this.requestDetails(placeId, HOTEL_DETAILS_FIELD_MASK, {
      sessionToken,
      languageCode,
    });
    const location = readLocation(data);
    if (!location) return null;
    return { placeId: data.id ?? placeId, address: data.formattedAddress ?? '', ...location };
  }

  /** Only the coordinates of a stored place id (no session). Null when Google has none. */
  async getHotelLocation(placeId: string): Promise<LatLng | null> {
    const data = await this.requestDetails(placeId, HOTEL_LOCATION_FIELD_MASK, {});
    return readLocation(data);
  }

  private requestDetails(
    placeId: string,
    fieldMask: string,
    query: Record<string, string>,
  ): Promise<PlaceDetailsResponse> {
    return this.google.request<PlaceDetailsResponse>({
      label: 'places:details',
      url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
      method: 'GET',
      keyIn: 'header',
      fieldMask,
      query,
    });
  }
}

/**
 * The Autocomplete (New) request body. With `near`: locationRestriction to a rectangle of
 * about 60 x 60 km around it, and `origin` so every place prediction carries distanceMeters
 * for the safety filter. Without it (old trips without coordinates, or a typed city while
 * the city search is unavailable) the body stays as before: suggestions from anywhere.
 */
export function hotelAutocompleteBody(
  input: string,
  sessionToken: string,
  languageCode: string,
  near?: LatLng,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    input,
    sessionToken,
    includedPrimaryTypes: HOTEL_PRIMARY_TYPES,
    languageCode,
  };
  if (near) {
    body.locationRestriction = { rectangle: areaAround(near, HOTEL_AREA_HALF_SIDE_METERS) };
    body.origin = { latitude: near.lat, longitude: near.lng };
  }
  return body;
}

/**
 * A rectangle (Google viewport) of `halfSideMeters` around `center`. Latitude is clamped to
 * the poles; longitude wraps, and Google reads low.longitude > high.longitude as a box that
 * crosses the 180th meridian.
 */
export function areaAround(center: LatLng, halfSideMeters: number) {
  const low = offsetMeters(center, -halfSideMeters, -halfSideMeters);
  const high = offsetMeters(center, halfSideMeters, halfSideMeters);
  const point = (p: LatLng) => ({
    latitude: Math.max(-90, Math.min(90, p.lat)),
    longitude: wrapLongitude(p.lng),
  });
  return { low: point(low), high: point(high) };
}

function wrapLongitude(lng: number): number {
  if (lng > 180) return lng - 360;
  if (lng < -180) return lng + 360;
  return lng;
}

/**
 * The safety filter for a request sent with `origin`: only a suggestion with a known distance
 * of at most the limit passes. Google leaves distanceMeters out when it is 0 (a hotel exactly
 * at the city's center point, in practice never), but also whenever it did not compute one;
 * such a suggestion cannot be checked, so it is dropped rather than trusted.
 */
export function isNearDestination(distanceMeters: number | undefined): boolean {
  return typeof distanceMeters === 'number' && distanceMeters <= HOTEL_MAX_DISTANCE_METERS;
}

function readLocation(data: PlaceDetailsResponse): LatLng | null {
  const lat = data.location?.latitude;
  const lng = data.location?.longitude;
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  return { lat, lng };
}
