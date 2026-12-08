import type { TripInterest } from '../trips/trip-options';
import type { FilteredPlace } from './place-verification';
import type { RestaurantSubcategory } from './google-type-map';

export type PlaceSource = 'fake' | 'geoapify' | 'google';

export type Place = {
  id: string;
  name: string;
  category: TripInterest;
  /** Cuisine group for category 'restaurants' (from Google's primaryType); undefined otherwise. */
  subcategory?: RestaurantSubcategory;
  lat: number;
  lng: number;
  address?: string;
  /** Straight-line distance from the search point, in meters (rounded). */
  distanceMeters: number;
  /** Google rating, 1 to 5; only with GOOGLE_PLACES_INCLUDE_RATING_AND_HOURS=true. */
  rating?: number;
  /** Number of Google ratings behind `rating`; same flag. */
  userRatingCount?: number;
  /** Only the fake provider sets this; Google opening hours are not requested. */
  openingHours?: string[];
  source: PlaceSource;
  /** true only when the data was confirmed by a real provider. */
  verified: boolean;
  /**
   * Set when the trip's search plan (LLM-proposed queries) ran: true when a plan
   * query found this place. Absent when no plan was used (the old behavior).
   */
  personalized?: boolean;
  /** Short Hebrew description built from the fields above (added by GET /trips/:id/places). */
  description?: string;
  /** 'template': the always-true sentence; AI wording comes from the descriptions endpoint. */
  descriptionSource?: 'template';
  /** Added by the user from the bank's search box (GET /trips/:id/places). */
  custom?: boolean;
  /** A custom place whose details could not be looked up now: a neutral name, no distance. */
  nameUnavailable?: boolean;
};

/**
 * A search with what it hid: `places` are verified only; `filtered` lists the places
 * that failed the verification rule (id and reason only, never sent to the client).
 */
export type PlaceSearchResult = { places: Place[]; filtered: FilteredPlace[] };

/** One search-plan query: free text for Google, and the interest (chip) it belongs to. */
export type PlanQuery = { interest: TripInterest; query: string };

export type SearchTextParams = {
  lat: number;
  lng: number;
  /** Results farther than this from (lat, lng) are dropped. */
  radiusMeters: number;
  queries: readonly PlanQuery[];
  /** The trip's interests: a result whose type matches none of them is dropped. */
  interests: readonly TripInterest[];
  languageCode?: string;
};

export type SearchNearbyParams = {
  lat: number;
  lng: number;
  radiusMeters: number;
  /** Empty array = all categories. */
  interests: TripInterest[];
  limit: number;
  /** Language for names/addresses (BCP-47, e.g. 'en', 'he'). Default 'en'. */
  languageCode?: string;
  /**
   * Only the extra restaurant-cuisine searches (loaded when the user opens the
   * restaurants chip), instead of the page-open searches. Default false.
   */
  cuisines?: boolean;
};
