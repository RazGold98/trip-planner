import type { TripInterest } from '../trips/trip-options';

export type PlaceSource = 'fake' | 'geoapify' | 'google';

export type Place = {
  id: string;
  name: string;
  category: TripInterest;
  lat: number;
  lng: number;
  address?: string;
  /** Straight-line distance from the search point, in meters (rounded). */
  distanceMeters: number;
  rating?: number;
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
};
