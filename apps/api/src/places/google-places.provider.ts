import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';
import { haversineMeters } from './geo';
import { GoogleApiClient } from './google-api.client';
import { dedupePlaces } from './dedupe';
import { categoryFor, categoryForPrimaryType, googleTypesFor } from './google-type-map';
import type { Place, SearchNearbyParams } from './place.types';
import { readPlacesConfig } from './places.config';
import { PlacesProvider } from './places.provider';

export const SEARCH_NEARBY_URL = 'https://places.googleapis.com/v1/places:searchNearby';

/** Google's hard limit for Nearby Search (New). */
export const GOOGLE_MAX_RESULTS = 20;

export const DEFAULT_LANGUAGE_CODE = 'en';

/**
 * Basic fields only. All of these, including primaryType, are in the
 * "Nearby Search Pro" SKU (checked 2026-11-29 on Google's Nearby Search
 * field mask docs). A request bills at the highest SKU among its fields.
 */
export const BASIC_FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.location',
  'places.formattedAddress',
  'places.types',
  'places.primaryType',
].join(',');

// TODO(places-details): rating and opening hours are billed at a higher SKU.
// They are only requested when GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true
// (default false). Check pricing and docs/google-terms.md before turning it on.
export const DETAILS_FIELDS = ['places.rating', 'places.regularOpeningHours.weekdayDescriptions'];

type GooglePlace = {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  formattedAddress?: string;
  types?: string[];
  /** Google's main type for the place, e.g. 'cafe' or 'hotel'. Can be missing. */
  primaryType?: string;
  rating?: number;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
};

type SearchNearbyResponse = { places?: GooglePlace[] };

export type DropReason =
  | 'missing fields'
  | 'primaryType not in interests'
  | 'no matching type'
  | 'outside radius'
  | 'duplicate'
  | 'over limit';

/** A Google result that searchNearby did not return. Debug only. */
export type DroppedPlace = { name: string; primaryType?: string; reason: DropReason };

/**
 * Places from Google Places API (New), Nearby Search.
 *
 * STORAGE RULE: results are returned to the client only. Do not save any of
 * this data (names, addresses, ratings, place coordinates) in MongoDB or in
 * any cache until the Google terms are checked (docs/google-terms.md).
 */
@Injectable()
export class GooglePlacesProvider extends PlacesProvider {
  private readonly includeDetails: boolean;

  /**
   * DEBUG ONLY (used by scripts/places-experiment.ts). Called after each
   * search with the Google results that were filtered out of that same
   * response, so it never costs an extra request. Not part of PlacesProvider
   * and not set by the app. Printed to the console only, never stored.
   */
  onDropped?: (dropped: DroppedPlace[]) => void;

  constructor(
    private readonly google: GoogleApiClient,
    config: ConfigService,
  ) {
    super();
    this.includeDetails = readPlacesConfig(config).googleIncludeRatingAndHours;
  }

  async searchNearby({
    lat,
    lng,
    radiusMeters,
    interests,
    limit,
    languageCode = DEFAULT_LANGUAGE_CODE,
  }: SearchNearbyParams): Promise<Place[]> {
    // Empty interests = all categories: no type filter, then keep only places
    // that match one of our interests.
    const wanted: readonly TripInterest[] = interests.length > 0 ? interests : TRIP_INTERESTS;
    const includedTypes = interests.length > 0 ? googleTypesFor(interests) : [];

    // No requested interest has a Google search type (none today, but the map may change):
    // nothing to search for, so don't spend a request.
    if (interests.length > 0 && includedTypes.length === 0) {
      this.onDropped?.([]);
      return [];
    }

    const body = {
      ...(includedTypes.length > 0 && { includedTypes }),
      maxResultCount: Math.min(Math.max(limit, 1), GOOGLE_MAX_RESULTS),
      languageCode,
      locationRestriction: {
        circle: { center: { latitude: lat, longitude: lng }, radius: radiusMeters },
      },
    };

    const data = await this.google.request<SearchNearbyResponse>({
      label: 'places:searchNearby',
      url: SEARCH_NEARBY_URL,
      method: 'POST',
      keyIn: 'header',
      fieldMask: this.includeDetails
        ? [BASIC_FIELD_MASK, ...DETAILS_FIELDS].join(',')
        : BASIC_FIELD_MASK,
      body,
    });

    const origin = { lat, lng };
    const dropped: DroppedPlace[] = [];
    const drop = (gp: GooglePlace, reason: DropReason) =>
      dropped.push({
        name: gp.displayName?.text ?? '(no name)',
        primaryType: gp.primaryType,
        reason,
      });

    const candidates: { place: Place; gp: GooglePlace }[] = [];
    for (const gp of data.places ?? []) {
      const result = this.toPlace(gp, origin, wanted);
      if (typeof result === 'string') drop(gp, result);
      else if (result.distanceMeters > radiusMeters) drop(gp, 'outside radius');
      else candidates.push({ place: result, gp });
    }
    candidates.sort((a, b) => a.place.distanceMeters - b.place.distanceMeters);

    // After sorting, so the nearest copy of a duplicate is the one kept.
    const unique = new Set(dedupePlaces(candidates.map((c) => c.place)));
    const kept: Place[] = [];
    for (const { place, gp } of candidates) {
      if (!unique.has(place)) drop(gp, 'duplicate');
      else if (kept.length >= limit) drop(gp, 'over limit');
      else kept.push(place);
    }

    this.onDropped?.(dropped);
    return kept;
  }

  private toPlace(
    gp: GooglePlace,
    origin: { lat: number; lng: number },
    wanted: readonly TripInterest[],
  ): Place | DropReason {
    const placeLat = gp.location?.latitude;
    const placeLng = gp.location?.longitude;
    const name = gp.displayName?.text;
    if (!gp.id || !name || typeof placeLat !== 'number' || typeof placeLng !== 'number') {
      return 'missing fields';
    }

    // primaryType decides the category. `types` is a loose list (a hotel can
    // list 'bar' and 'cafe'), so it is only used when primaryType is missing.
    // A primaryType that maps to none of the wanted interests drops the place.
    const category = gp.primaryType
      ? categoryForPrimaryType(gp.primaryType, wanted)
      : categoryFor(gp.types ?? [], wanted);
    if (!category) return gp.primaryType ? 'primaryType not in interests' : 'no matching type';

    const position = { lat: placeLat, lng: placeLng };
    const place: Place = {
      id: gp.id,
      name,
      category,
      ...position,
      distanceMeters: Math.round(haversineMeters(origin, position)),
      source: 'google',
      // Existence and location come from Google.
      verified: true,
    };
    if (gp.formattedAddress) place.address = gp.formattedAddress;
    if (this.includeDetails) {
      if (typeof gp.rating === 'number') place.rating = gp.rating;
      const hours = gp.regularOpeningHours?.weekdayDescriptions;
      if (hours?.length) place.openingHours = hours;
    }
    return place;
  }
}
