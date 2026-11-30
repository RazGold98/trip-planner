import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { User } from '../users/user.schema';
import {
  TRIP_INTERESTS,
  TRIP_NOTES_MAX_LENGTH,
  TRIP_PURPOSES,
  type TripInterest,
  type TripPurpose,
} from './trip-options';

@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class Trip {
  /** Owner of the trip. Every query must filter by this. */
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: User.name, required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ required: true, trim: true })
  destinationCity: string;

  @Prop({ required: true, trim: true })
  destinationCountry: string;

  @Prop({ required: true, trim: true })
  hotelName: string;

  @Prop({ trim: true })
  hotelAddress?: string;

  /**
   * Google place id of the hotel the user picked, if any. Place ids may be stored
   * indefinitely. Coordinates are NOT stored here (Google allows caching them for
   * 30 days only): see TripLocation.
   */
  @Prop({ trim: true, maxlength: 300 })
  googlePlaceId?: string;

  @Prop({ required: true })
  startDate: Date;

  @Prop({ required: true })
  endDate: Date;

  @Prop({
    type: [String],
    enum: TRIP_PURPOSES,
    required: true,
    validate: {
      validator: (value: string[]) => Array.isArray(value) && value.length > 0,
      message: 'A trip needs at least one purpose',
    },
  })
  purposes: TripPurpose[];

  @Prop({ type: [String], enum: TRIP_INTERESTS, default: [] })
  interests: TripInterest[];

  @Prop({ trim: true, maxlength: TRIP_NOTES_MAX_LENGTH })
  notes?: string;

  /** Set automatically by Mongoose (timestamps). */
  createdAt: Date;
}

export type TripDocument = HydratedDocument<Trip>;

export const TripSchema = SchemaFactory.createForClass(Trip);

// Supports GET /trips: "my trips, newest first".
TripSchema.index({ userId: 1, createdAt: -1 });
