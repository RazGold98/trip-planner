import type { ConfigService } from '@nestjs/config';
import type { TripInterest } from '../trips/trip-options';
import { findFakePlace } from './fake-places.provider';
import { GoogleApiClient, GoogleUpstreamError } from './google-api.client';
import { PLACE_DETAILS_URL } from './hotel-autocomplete.service';
import { DailyCap } from './place-details.service';
import { readPlacesConfig } from './places.config';

/**
 * Minimal data to show a saved schedule item again (its name, where it is, what it is,
 * whether it is open). Place Details (New), checked 2026-12-04: displayName, primaryType,
 * businessStatus and googleMapsUri are the Pro SKU; location and types are Essentials,
 * so one request is billed as Place Details Pro. Nothing here is stored.
 */
export const LOOKUP_FIELD_MASK =
  'displayName,location,primaryType,types,businessStatus,googleMapsUri';

export type LookedUpPlace = {
  id: string;
  name?: string;
  lat?: number;
  lng?: number;
  primaryType?: string;
  types?: string[];
  businessStatus?: string;
  googleMapsUri?: string;
  /** Known directly (fake data); Google places get it from their types. */
  category?: TripInterest;
  subcategory?: string;
  source: 'google' | 'fake';
};

/** The Nest injection token: Google, or the fake places. */
export abstract class PlaceLookupSource {
  /** The place, or null when it does not exist. Throws on limits and errors. */
  abstract lookup(placeId: string): Promise<LookedUpPlace | null>;
}

export class FakePlaceLookupSource extends PlaceLookupSource {
  readonly calls: string[] = [];

  async lookup(placeId: string): Promise<LookedUpPlace | null> {
    this.calls.push(placeId);
    const place = findFakePlace(placeId);
    if (!place) return null;
    return {
      id: place.id,
      name: place.name || undefined,
      lat: place.lat,
      lng: place.lng,
      businessStatus: place.businessStatus,
      category: place.category,
      subcategory: place.subcategory,
      source: 'fake',
    };
  }
}

type GoogleLookup = {
  displayName?: { text?: unknown };
  location?: { latitude?: unknown; longitude?: unknown };
  primaryType?: unknown;
  types?: unknown;
  businessStatus?: unknown;
  googleMapsUri?: unknown;
};

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;
const num = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** Place Details (New) with the minimal mask, its own daily cap and the shared quota. */
export class GooglePlaceLookupSource extends PlaceLookupSource {
  readonly cap: DailyCap;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    this.cap = new DailyCap(
      readPlacesConfig(config).googleResolveMaxRequestsPerDay,
      'GOOGLE_RESOLVE_MAX_REQUESTS_PER_DAY',
    );
  }

  /** Null when Google does not know the place id (404); throws on caps and other errors. */
  async lookup(placeId: string): Promise<LookedUpPlace | null> {
    this.cap.consume();
    let data: GoogleLookup;
    try {
      data = await this.google.request<GoogleLookup>({
        label: 'places:details(resolve)',
        url: `${PLACE_DETAILS_URL}/${encodeURIComponent(placeId)}`,
        method: 'GET',
        keyIn: 'header',
        query: { languageCode: 'en' },
        fieldMask: LOOKUP_FIELD_MASK,
      });
    } catch (err) {
      // A removed or obsolete place id: it is gone, not a failure to retry.
      if (err instanceof GoogleUpstreamError && err.upstreamStatus === 404) return null;
      throw err;
    }
    return {
      id: placeId,
      name: str(data.displayName?.text),
      lat: num(data.location?.latitude),
      lng: num(data.location?.longitude),
      primaryType: str(data.primaryType),
      types: Array.isArray(data.types)
        ? data.types.filter((t): t is string => typeof t === 'string')
        : [],
      businessStatus: str(data.businessStatus),
      googleMapsUri: str(data.googleMapsUri),
      source: 'google',
    };
  }
}
