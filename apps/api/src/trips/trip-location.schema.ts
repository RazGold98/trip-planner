import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/** Google allows caching coordinates for up to 30 days; we keep them for 25. */
export const TRIP_LOCATION_TTL_DAYS = 25;
export const TRIP_LOCATION_TTL_MS = TRIP_LOCATION_TTL_DAYS * 24 * 60 * 60 * 1000;

export const TRIP_LOCATION_SOURCES = ['place_details', 'geocoding'] as const;
export type TripLocationSource = (typeof TRIP_LOCATION_SOURCES)[number];

/**
 * Cached hotel coordinates of a trip, kept apart from the Trip so they can expire.
 * MongoDB deletes a document once expiresAt has passed (TTL index below).
 */
@Schema({ collection: 'trip_locations' })
export class TripLocation {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  tripId: Types.ObjectId;

  @Prop({ required: true, min: -90, max: 90 })
  lat: number;

  @Prop({ required: true, min: -180, max: 180 })
  lng: number;

  @Prop({ type: String, required: true, enum: TRIP_LOCATION_SOURCES })
  source: TripLocationSource;

  @Prop({ required: true })
  fetchedAt: Date;

  @Prop({ required: true })
  expiresAt: Date;
}

export type TripLocationDocument = HydratedDocument<TripLocation>;

export const TripLocationSchema = SchemaFactory.createForClass(TripLocation);

// One location per trip.
TripLocationSchema.index({ tripId: 1 }, { unique: true });
// TTL: the document is removed when expiresAt is reached.
TripLocationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
