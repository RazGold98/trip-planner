import type { ConfigService } from '@nestjs/config';
import { allFakePlaces } from './fake-places.provider';
import { GoogleApiClient } from './google-api.client';
import { BASIC_FIELD_MASK, DETAILS_FIELDS, SEARCH_TEXT_URL } from './google-places.provider';
import { DailyCap } from './place-details.service';
import { readPlacesConfig } from './places.config';

/**
 * "Find a specific place by name" for the bank's search box: ONE Text Search (New)
 * request per search, biased to a circle around the hotel. The same fields as the bank's
 * searches (Text Search Pro: id, name, location, address, types, primary type, business
 * status; rating only with GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true, as everywhere).
 * Nothing is stored.
 */

/** Results farther than this from the hotel are dropped (also the bias circle). */
export const PLACE_SEARCH_RADIUS_METERS = 25_000;
/** Asked from Google per search (one request whatever the count); at most 5 are shown. */
export const PLACE_SEARCH_PAGE_SIZE = 10;
export const PLACE_SEARCH_LANGUAGE = 'en';

/** One raw result, read leniently (verification and categories happen in the service). */
export type PlaceSearchHit = {
  id?: string;
  name?: string;
  lat?: number;
  lng?: number;
  address?: string;
  primaryType?: string;
  types?: string[];
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  /** Known directly for fake places. */
  category?: string;
  subcategory?: string;
  source: 'google' | 'fake';
};

/** The Nest injection token: Google, or the fake places. */
export abstract class PlaceSearchSource {
  /** Throws DetailsLimitReachedError / 503 on caps, 502 on Google errors. */
  abstract search(query: string, center: { lat: number; lng: number }): Promise<PlaceSearchHit[]>;
}

type GoogleHit = {
  id?: unknown;
  displayName?: { text?: unknown };
  location?: { latitude?: unknown; longitude?: unknown };
  formattedAddress?: unknown;
  primaryType?: unknown;
  types?: unknown;
  businessStatus?: unknown;
  rating?: unknown;
  userRatingCount?: unknown;
};

const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export class GooglePlaceSearchSource extends PlaceSearchSource {
  readonly cap: DailyCap;
  private readonly includeRating: boolean;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    const settings = readPlacesConfig(config);
    this.cap = new DailyCap(
      settings.googlePlaceSearchMaxRequestsPerDay,
      'GOOGLE_PLACE_SEARCH_MAX_REQUESTS_PER_DAY',
    );
    this.includeRating = settings.googleIncludeRatingAndHours;
  }

  async search(query: string, center: { lat: number; lng: number }): Promise<PlaceSearchHit[]> {
    this.cap.consume();
    // The shared daily cap is counted inside GoogleApiClient.request.
    const data = await this.google.request<{ places?: GoogleHit[] }>({
      label: 'places:searchText(search box)',
      url: SEARCH_TEXT_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: this.includeRating
        ? [BASIC_FIELD_MASK, ...DETAILS_FIELDS].join(',')
        : BASIC_FIELD_MASK,
      body: {
        textQuery: query,
        pageSize: PLACE_SEARCH_PAGE_SIZE,
        languageCode: PLACE_SEARCH_LANGUAGE,
        locationBias: {
          circle: {
            center: { latitude: center.lat, longitude: center.lng },
            radius: PLACE_SEARCH_RADIUS_METERS,
          },
        },
      },
    });
    return (data.places ?? []).map((hit) => ({
      id: str(hit.id),
      name: str(hit.displayName?.text),
      lat: num(hit.location?.latitude),
      lng: num(hit.location?.longitude),
      address: str(hit.formattedAddress),
      primaryType: str(hit.primaryType),
      types: Array.isArray(hit.types)
        ? hit.types.filter((t): t is string => typeof t === 'string')
        : [],
      businessStatus: str(hit.businessStatus),
      ...(this.includeRating
        ? { rating: num(hit.rating), userRatingCount: num(hit.userRatingCount) }
        : {}),
      source: 'google' as const,
    }));
  }
}

/**
 * The fake places whose name contains the query (case-insensitive), the hidden ones too:
 * deterministic, no network. Records every query.
 */
export class FakePlaceSearchSource extends PlaceSearchSource {
  readonly calls: string[] = [];

  async search(query: string): Promise<PlaceSearchHit[]> {
    this.calls.push(query);
    const wanted = query.toLowerCase();
    return allFakePlaces()
      .filter((place) => place.name.toLowerCase().includes(wanted))
      .slice(0, PLACE_SEARCH_PAGE_SIZE)
      .map((place) => ({
        id: place.id,
        name: place.name,
        lat: place.lat,
        lng: place.lng,
        address: place.address,
        businessStatus: place.businessStatus,
        rating: place.rating,
        category: place.category,
        subcategory: place.subcategory,
        source: 'fake' as const,
      }));
  }
}
