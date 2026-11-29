import { Injectable } from '@nestjs/common';
import { GoogleApiClient } from './google-api.client';

export const GEOCODE_URL = 'https://maps.googleapis.com/maps/api/geocode/json';

export const DEFAULT_GEOCODE_LANGUAGE = 'en';

export type GeocodeOptions = {
  /** Language for formattedAddress (e.g. 'en', 'he'). Default 'en'. */
  languageCode?: string;
};

export type GeocodeResult = { lat: number; lng: number; formattedAddress: string };

type GeocodeResponse = {
  status?: string;
  results?: {
    formatted_address?: string;
    geometry?: { location?: { lat?: number; lng?: number } };
  }[];
};

/**
 * Address/place text -> coordinates, via the Google Geocoding API.
 * Uses the same key and the same daily cap as Places (GoogleApiClient).
 * Not wired into trips yet.
 */
@Injectable()
export class GeocodingService {
  constructor(private readonly google: GoogleApiClient) {}

  /** The best match, or null when the query is blank or Google finds nothing. */
  async geocode(query: string, options: GeocodeOptions = {}): Promise<GeocodeResult | null> {
    const address = query.trim();
    if (!address) return null;

    const data = await this.google.request<GeocodeResponse>({
      label: 'geocode',
      url: GEOCODE_URL,
      method: 'GET',
      keyIn: 'query',
      // The Geocoding API calls this parameter `language`.
      query: { address, language: options.languageCode ?? DEFAULT_GEOCODE_LANGUAGE },
    });

    // Geocoding reports errors as HTTP 200 with a status field.
    if (data.status === 'ZERO_RESULTS') return null;
    if (data.status !== 'OK') {
      // Status code only; error_message is not logged or returned.
      throw this.google.upstreamError('geocode', `status ${String(data.status)}`);
    }

    const first = data.results?.[0];
    const lat = first?.geometry?.location?.lat;
    const lng = first?.geometry?.location?.lng;
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;

    return { lat, lng, formattedAddress: first?.formatted_address ?? '' };
  }
}
