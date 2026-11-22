import type { Place, SearchNearbyParams } from './place.types';

/**
 * Contract for any places data source (fake, Geoapify, Google...).
 * The abstract class itself is the Nest injection token:
 *   constructor(private readonly places: PlacesProvider) {}
 * Swap the implementation in PlacesModule without touching callers.
 */
export abstract class PlacesProvider {
  /** Places within radiusMeters of (lat, lng), sorted by distance ascending. */
  abstract searchNearby(params: SearchNearbyParams): Promise<Place[]>;
}
