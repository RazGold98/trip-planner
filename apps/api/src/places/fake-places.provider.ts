import { Injectable } from '@nestjs/common';
import type { TripInterest } from '../trips/trip-options';
import { haversineMeters, offsetMeters, type LatLng } from './geo';
import type { Place, SearchNearbyParams, SearchTextParams } from './place.types';
import { PlacesProvider } from './places.provider';

/** Fixed center for the invented data (central Rome). */
export const FAKE_CENTER: LatLng = { lat: 41.9028, lng: 12.4964 };

type FakeSeed = {
  id: string;
  name: string;
  category: TripInterest;
  subcategory?: Place['subcategory'];
  /** Position relative to FAKE_CENTER, in meters. */
  north: number;
  east: number;
  address?: string;
  rating?: number;
  openingHours?: string[];
};

/** Invented places for development and tests. Not real businesses. */
const SEEDS: FakeSeed[] = [
  {
    id: 'fake-01',
    name: 'Fake Coffee Corner',
    category: 'coffee_and_cafes',
    north: 0,
    east: -80,
    rating: 4.5,
    openingHours: ['Mon-Sun 07:00-19:00'],
  },
  {
    id: 'fake-02',
    name: 'Fake Street Pizza Stand',
    category: 'street_food',
    north: 0,
    east: 150,
    rating: 4.2,
  },
  {
    id: 'fake-03',
    name: 'Fake Museum of Old Coins',
    category: 'museums',
    north: 200,
    east: 0,
    address: '1 Fake Street',
    rating: 4.6,
    openingHours: ['Tue-Sun 09:00-18:00'],
  },
  {
    id: 'fake-04',
    name: 'Fake Morning Market',
    category: 'local_markets',
    north: -210,
    east: -210,
    openingHours: ['Mon-Sat 06:00-13:00'],
  },
  {
    id: 'fake-05',
    name: 'Fake Ancient Ruins',
    category: 'history_sites',
    north: 0,
    east: 500,
    rating: 4.8,
  },
  {
    id: 'fake-06',
    name: 'Fake Trattoria Elegante',
    category: 'restaurants',
    subcategory: 'italian',
    north: 700,
    east: 0,
    address: '7 Fake Avenue',
    rating: 4.4,
  },
  {
    id: 'fake-07',
    name: 'Fake Domed Church',
    category: 'architecture',
    north: -900,
    east: 0,
    rating: 4.7,
  },
  { id: 'fake-08', name: 'Fake Shopping Gallery', category: 'shopping', north: 0, east: 1000 },
  {
    id: 'fake-09',
    name: 'Fake Modern Art Space',
    category: 'art_galleries',
    north: 0,
    east: -1200,
    rating: 4.1,
  },
  {
    id: 'fake-10',
    name: 'Fake Cocktail Lounge',
    category: 'bars_and_cocktails',
    north: -1800,
    east: 0,
    rating: 4.3,
    openingHours: ['Mon-Sun 18:00-02:00'],
  },
  { id: 'fake-11', name: 'Fake Night District', category: 'nightlife', north: 0, east: 2200 },
  {
    id: 'fake-12',
    name: 'Fake Wine Cellar',
    category: 'wine_tasting',
    north: 1770,
    east: 1770,
    rating: 4.6,
  },
  {
    id: 'fake-13',
    name: 'Fake Jazz Club',
    category: 'live_music',
    north: 4000,
    east: 0,
    rating: 4.5,
  },
  { id: 'fake-14', name: 'Fake City Park', category: 'nature', north: 0, east: -6000, rating: 4.4 },
  { id: 'fake-15', name: 'Fake Hill Trail', category: 'hiking', north: 8500, east: 8500 },
  {
    id: 'fake-16',
    name: 'Fake Sushi Bar',
    category: 'restaurants',
    subcategory: 'sushi',
    north: -900,
    east: 400,
  },
  {
    id: 'fake-17',
    name: 'Fake Green Kitchen',
    category: 'restaurants',
    subcategory: 'vegan',
    north: 1300,
    east: -700,
  },
  {
    id: 'fake-18',
    name: 'Fake Pizza Corner',
    category: 'restaurants',
    subcategory: 'pizza',
    north: 200,
    east: -1600,
  },
];

const FAKE_PLACES = SEEDS.map(({ north, east, ...rest }) => ({
  ...rest,
  ...offsetMeters(FAKE_CENTER, north, east),
}));

@Injectable()
export class FakePlacesProvider extends PlacesProvider {
  async searchNearby({
    lat,
    lng,
    radiusMeters,
    interests,
    limit,
    cuisines = false,
  }: SearchNearbyParams): Promise<Place[]> {
    const wanted = new Set<TripInterest>(interests);
    // The cuisine searches only find restaurants (and only for a trip that has them).
    if (cuisines) {
      if (wanted.size > 0 && !wanted.has('restaurants')) return [];
      wanted.clear();
      wanted.add('restaurants');
    }

    return FAKE_PLACES.filter((place) => wanted.size === 0 || wanted.has(place.category))
      .map((place): Place => ({
        ...place,
        distanceMeters: Math.round(haversineMeters({ lat, lng }, place)),
        source: 'fake',
        verified: false,
      }))
      .filter((place) => place.distanceMeters <= radiusMeters)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, limit);
  }

  /**
   * Deterministic stand-in for Text Search: for each query, the up to 3 nearest fake
   * places in the query's interest (within the radius). No network.
   */
  async searchText({ lat, lng, radiusMeters, queries }: SearchTextParams): Promise<Place[]> {
    const byId = new Map<string, Place>();
    for (const query of queries) {
      FAKE_PLACES.filter((place) => place.category === query.interest)
        .map((place): Place => ({
          ...place,
          distanceMeters: Math.round(haversineMeters({ lat, lng }, place)),
          source: 'fake',
          verified: false,
        }))
        .filter((place) => place.distanceMeters <= radiusMeters)
        .sort((a, b) => a.distanceMeters - b.distanceMeters)
        .slice(0, 3)
        .forEach((place) => byId.set(place.id, place));
    }
    return [...byId.values()].sort((a, b) => a.distanceMeters - b.distanceMeters);
  }
}
