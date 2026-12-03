import type { TripInterest } from '../trips/trip-options';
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
