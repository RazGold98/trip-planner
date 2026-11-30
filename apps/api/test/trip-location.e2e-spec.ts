import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';
import { LocationService } from '../src/trips/location.service';
import {
  TRIP_LOCATION_TTL_DAYS,
  TRIP_LOCATION_TTL_MS,
  TripLocation,
  TripLocationSchema,
} from '../src/trips/trip-location.schema';
import { createTestApp, FAKE_GEOCODE_RESULT, FAKE_HOTEL_LOCATION, TestApp } from './utils/test-app';

/**
 * TripLocation caches a trip's hotel coordinates for 25 days (Google allows 30),
 * and LocationService.getOrResolve reads or resolves them.
 */
describe('TripLocation and LocationService (e2e, fake Google)', () => {
  let t: TestApp;
  let connection: Connection;
  let locations: LocationService;
  let locationModel: Model<TripLocation>;

  const trip = (overrides: Record<string, unknown> = {}) => ({
    _id: new Types.ObjectId(),
    hotelName: 'Hotel Artemide',
    hotelAddress: 'Via Nazionale 22',
    destinationCity: 'Rome',
    destinationCountry: 'Italy',
    ...overrides,
  });

  const storedFor = (tripId: Types.ObjectId) =>
    connection.collection('trip_locations').findOne({ tripId });

  beforeAll(async () => {
    t = await createTestApp();
    connection = t.app.get<Connection>(getConnectionToken());
    locations = t.app.get(LocationService);
    locationModel = t.app.get<Model<TripLocation>>(getModelToken(TripLocation.name));
    // autoIndex builds indexes in the background; wait so the index checks see them.
    await locationModel.syncIndexes();
  });

  beforeEach(() => {
    t.geocoding.reset();
    t.hotels.reset();
  });

  afterEach(async () => {
    await connection.collection('trip_locations').deleteMany({});
  });

  afterAll(async () => {
    await t?.close();
  });

  describe('schema', () => {
    it('defines a TTL index on expiresAt that expires at that date', () => {
      expect(TripLocationSchema.indexes()).toContainEqual([
        { expiresAt: 1 },
        expect.objectContaining({ expireAfterSeconds: 0 }),
      ]);
    });

    it('defines a unique index on tripId', () => {
      expect(TripLocationSchema.indexes()).toContainEqual([
        { tripId: 1 },
        expect.objectContaining({ unique: true }),
      ]);
    });

    it('creates both indexes in MongoDB', async () => {
      const indexes = await connection.collection('trip_locations').indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
          expect.objectContaining({ key: { tripId: 1 }, unique: true }),
        ]),
      );
    });

    it('keeps locations for 25 days', () => {
      expect(TRIP_LOCATION_TTL_DAYS).toBe(25);
      expect(TRIP_LOCATION_TTL_MS).toBe(25 * 24 * 60 * 60 * 1000);
    });
  });

  describe('save', () => {
    it('stores the location with fetchedAt and expiresAt 25 days later, one per trip', async () => {
      const tripId = new Types.ObjectId();
      await locations.save(tripId, { lat: 1, lng: 2 }, 'geocoding');
      await locations.save(tripId, { lat: 3, lng: 4 }, 'place_details');

      expect(await connection.collection('trip_locations').countDocuments({ tripId })).toBe(1);
      const stored = await storedFor(tripId);
      expect(stored).toMatchObject({ lat: 3, lng: 4, source: 'place_details' });
      expect(stored!.expiresAt.getTime() - stored!.fetchedAt.getTime()).toBe(TRIP_LOCATION_TTL_MS);
    });
  });

  describe('getOrResolve', () => {
    it('returns the stored location without calling Google', async () => {
      const t1 = trip({ googlePlaceId: 'ChIJabc' });
      await locations.save(t1._id, { lat: 10, lng: 20 }, 'geocoding');

      await expect(locations.getOrResolve(t1)).resolves.toEqual({ lat: 10, lng: 20 });
      expect(t.hotels.locationCalls).toHaveLength(0);
      expect(t.geocoding.calls).toHaveLength(0);
    });

    it('ignores an expired location that MongoDB has not removed yet, and resolves again', async () => {
      const t1 = trip();
      await connection.collection('trip_locations').insertOne({
        tripId: t1._id,
        lat: 10,
        lng: 20,
        source: 'geocoding',
        fetchedAt: new Date(Date.now() - 2 * TRIP_LOCATION_TTL_MS),
        expiresAt: new Date(Date.now() - TRIP_LOCATION_TTL_MS),
      });

      await expect(locations.getOrResolve(t1)).resolves.toEqual({
        lat: FAKE_GEOCODE_RESULT.lat,
        lng: FAKE_GEOCODE_RESULT.lng,
      });
      expect(t.geocoding.calls).toHaveLength(1);
    });

    it('resolves by googlePlaceId with Place Details and stores it as place_details', async () => {
      const t1 = trip({ googlePlaceId: 'ChIJabc' });

      await expect(locations.getOrResolve(t1)).resolves.toEqual(FAKE_HOTEL_LOCATION);
      expect(t.hotels.locationCalls).toEqual(['ChIJabc']);
      expect(t.geocoding.calls).toHaveLength(0);
      expect(await storedFor(t1._id)).toMatchObject({
        ...FAKE_HOTEL_LOCATION,
        source: 'place_details',
      });
    });

    it('resolves by geocoding the hotel text when there is no googlePlaceId', async () => {
      const t1 = trip({ hotelAddress: '' });

      await expect(locations.getOrResolve(t1)).resolves.toEqual({
        lat: FAKE_GEOCODE_RESULT.lat,
        lng: FAKE_GEOCODE_RESULT.lng,
      });
      expect(t.geocoding.calls).toEqual(['Hotel Artemide, Rome, Italy']);
      expect(t.hotels.locationCalls).toHaveLength(0);
      expect(await storedFor(t1._id)).toMatchObject({ source: 'geocoding' });
    });

    it('returns null and stores nothing when nothing is found', async () => {
      t.geocoding.returnNull();
      t.hotels.returnNull();

      await expect(locations.getOrResolve(trip())).resolves.toBeNull();
      await expect(locations.getOrResolve(trip({ googlePlaceId: 'ChIJabc' }))).resolves.toBeNull();
      expect(await connection.collection('trip_locations').countDocuments()).toBe(0);
    });
  });
});
