import type { Place, SearchNearbyParams, SearchTextParams } from './place.types';

/**
 * Contract for any places data source (fake, Geoapify, Google...).
 * The abstract class itself is the Nest injection token:
 *   constructor(private readonly places: PlacesProvider) {}
 * Swap the implementation in PlacesModule without touching callers.
 */
export abstract class PlacesProvider {
  /** Places within radiusMeters of (lat, lng), sorted by distance ascending. */
  abstract searchNearby(params: SearchNearbyParams): Promise<Place[]>;

  /**
   * Places found by free-text queries (the trip's search plan) near (lat, lng), within
   * radiusMeters, sorted by distance. Every place still comes from the provider.
   */
  abstract searchText(params: SearchTextParams): Promise<Place[]>;
}
