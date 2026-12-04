import type { Place, PlaceSearchResult, SearchNearbyParams, SearchTextParams } from './place.types';

/**
 * Contract for any places data source (fake, Geoapify, Google...).
 * The abstract class itself is the Nest injection token:
 *   constructor(private readonly places: PlacesProvider) {}
 * Swap the implementation in PlacesModule without touching callers.
 *
 * Every place returned is verified (place-verification.ts): the *Report methods also
 * say which places were hidden and why.
 */
export abstract class PlacesProvider {
  /** Verified places within radiusMeters of (lat, lng), sorted by distance, plus the hidden ones. */
  abstract searchNearbyReport(params: SearchNearbyParams): Promise<PlaceSearchResult>;

  /**
   * Verified places found by free-text queries (the trip's search plan) near (lat, lng),
   * within radiusMeters, sorted by distance, plus the hidden ones.
   */
  abstract searchTextReport(params: SearchTextParams): Promise<PlaceSearchResult>;

  /** The verified places only. */
  async searchNearby(params: SearchNearbyParams): Promise<Place[]> {
    return (await this.searchNearbyReport(params)).places;
  }

  /** The verified places only. */
  async searchText(params: SearchTextParams): Promise<Place[]> {
    return (await this.searchTextReport(params)).places;
  }
}
