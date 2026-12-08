import { Injectable } from '@nestjs/common';
import type { TripInterest } from '../trips/trip-options';
import { haversineMeters, offsetMeters, type LatLng } from './geo';
import { type FilteredPlace, verifyPlace } from './place-verification';
import type { Place, PlaceSearchResult, SearchNearbyParams, SearchTextParams } from './place.types';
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
  /** Google-style business status; normal seeds are OPERATIONAL. */
  businessStatus?: string;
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

/**
 * Places that fail the verification rule, near the center so every search sees them:
 * hidden from results and counted in filteredOut (one per reason).
 */
export const FAKE_HIDDEN_SEEDS: FakeSeed[] = [
  {
    id: 'fake-closed-1',
    name: 'Fake Closed Museum',
    category: 'museums',
    north: 300,
    east: 300,
    businessStatus: 'CLOSED_PERMANENTLY',
  },
  {
    id: 'fake-closed-2',
    name: 'Fake Renovating Cafe',
    category: 'coffee_and_cafes',
    north: -200,
    east: 100,
    businessStatus: 'CLOSED_TEMPORARILY',
  },
  {
    id: 'fake-unknown-1',
    name: 'Fake Mystery Bar',
    category: 'bars_and_cocktails',
    north: 150,
    east: -150,
  },
  {
    id: 'fake-nameless-1',
    name: '',
    category: 'restaurants',
    north: 100,
    east: 600,
    businessStatus: 'OPERATIONAL',
  },
];

const FAKE_PLACES = [
  ...SEEDS.map((seed) => ({ businessStatus: 'OPERATIONAL', ...seed })),
  ...FAKE_HIDDEN_SEEDS,
].map(({ north, east, ...rest }) => ({
  ...rest,
  ...offsetMeters(FAKE_CENTER, north, east),
}));

type FakePlace = (typeof FAKE_PLACES)[number];

/** Every fake place, the hidden (not operational) ones too: the fake name search reads it. */
export function allFakePlaces(): readonly FakePlace[] {
  return FAKE_PLACES;
}

/** One fake place by id (with its business status), for the fake place lookup. */
export function findFakePlace(id: string): FakePlace | undefined {
  return FAKE_PLACES.find((place) => place.id === id);
}

/** Splits fake places into verified (as Place) and hidden (id + reason), like Google. */
function partition(places: FakePlace[], origin: { lat: number; lng: number }): PlaceSearchResult {
  const shown: Place[] = [];
  const filtered: FilteredPlace[] = [];
  for (const { businessStatus, ...place } of places) {
    const check = verifyPlace({ ...place, businessStatus });
    if (!check.verified) {
      filtered.push({ id: place.id, reason: check.reason });
      continue;
    }
    shown.push({
      ...place,
      distanceMeters: Math.round(haversineMeters(origin, place)),
      source: 'fake',
      verified: false,
    });
  }
  shown.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return { places: shown, filtered };
}

@Injectable()
export class FakePlacesProvider extends PlacesProvider {
  async searchNearbyReport({
    lat,
    lng,
    radiusMeters,
    interests,
    limit,
    cuisines = false,
  }: SearchNearbyParams): Promise<PlaceSearchResult> {
    const wanted = new Set<TripInterest>(interests);
    // The cuisine searches only find restaurants (and only for a trip that has them).
    if (cuisines) {
      if (wanted.size > 0 && !wanted.has('restaurants')) return { places: [], filtered: [] };
      wanted.clear();
      wanted.add('restaurants');
    }

    const origin = { lat, lng };
    const result = partition(
      FAKE_PLACES.filter((place) => wanted.size === 0 || wanted.has(place.category)).filter(
        (place) => haversineMeters(origin, place) <= radiusMeters,
      ),
      origin,
    );
    return { places: result.places.slice(0, limit), filtered: result.filtered };
  }

  /**
   * Deterministic stand-in for Text Search: for each query, the up to 3 nearest fake
   * places in the query's interest (within the radius), verified or not. No network.
   */
  async searchTextReport({
    lat,
    lng,
    radiusMeters,
    queries,
  }: SearchTextParams): Promise<PlaceSearchResult> {
    const origin = { lat, lng };
    const byId = new Map<string, FakePlace>();
    for (const query of queries) {
      FAKE_PLACES.filter((place) => place.category === query.interest)
        .map((place) => ({ place, distance: haversineMeters(origin, place) }))
        .filter(({ distance }) => distance <= radiusMeters)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 3)
        .forEach(({ place }) => byId.set(place.id, place));
    }
    return partition([...byId.values()], origin);
  }
}
