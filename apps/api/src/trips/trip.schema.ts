import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { isIanaTimeZone } from '../common/time-zone';
import { User } from '../users/user.schema';
import {
  TRIP_INTERESTS,
  TRIP_NOTES_MAX_LENGTH,
  TRIP_PURPOSES,
  TRIP_TIME_PATTERN,
  type TripInterest,
  type TripPurpose,
} from './trip-options';

/** A place the user found with the bank's search box: its Google place id ONLY (allowed to store). */
@Schema({ _id: false })
export class CustomPlace {
  @Prop({ required: true, maxlength: 300 })
  placeId: string;

  @Prop({ required: true })
  createdAt: Date;
}
const CustomPlaceSchema = SchemaFactory.createForClass(CustomPlace);

/** Most places a user may add to one trip's bank. */
export const MAX_CUSTOM_PLACES = 50;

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

  /**
   * The canonical destination picked in the city search (missing on old trips and on
   * trips saved with a free-text city). destinationCity / destinationCountry hold the
   * Hebrew names then.
   */
  @Prop({ trim: true, maxlength: 300 })
  destinationPlaceId?: string;

  @Prop({ trim: true, maxlength: 100 })
  destinationCityHe?: string;

  @Prop({ trim: true, maxlength: 100 })
  destinationCityEn?: string;

  @Prop({ trim: true, maxlength: 100 })
  destinationCountryHe?: string;

  @Prop({ trim: true, maxlength: 100 })
  destinationCountryEn?: string;

  @Prop({ type: String, match: /^[A-Z]{2}$/ })
  destinationCountryCode?: string;

  /**
   * The city's coordinates from Google: kept for at most 25 days (Google allows caching
   * coordinates for 30), so they are hidden after destinationLocationExpiresAt.
   */
  @Prop({ min: -90, max: 90 })
  destinationLat?: number;

  @Prop({ min: -180, max: 180 })
  destinationLng?: number;

  @Prop()
  destinationLocationExpiresAt?: Date;

  /**
   * The destination's IANA zone ("Europe/Amsterdam"), computed by us offline from the
   * coordinates (not Google content: kept permanently). Missing on old trips: the bot
   * uses TELEGRAM_DEFAULT_TIMEZONE then.
   */
  @Prop({
    type: String,
    maxlength: 64,
    validate: { validator: isIanaTimeZone, message: 'Not an IANA time zone' },
  })
  destinationTimeZone?: string;

  /** Optional: landing time on the first day ("HH:mm", local). Missing = 12:00 for the schedule builder. */
  @Prop({ type: String, match: TRIP_TIME_PATTERN })
  arrivalTime?: string;

  /** Optional: the flight home on the last day ("HH:mm", local). Missing = 18:00 for the schedule builder. */
  @Prop({ type: String, match: TRIP_TIME_PATTERN })
  departureTime?: string;

  /**
   * Places added from the bank's search box (ids only, at most MAX_CUSTOM_PLACES, no
   * repeats). Names and details are looked up when the bank is shown, never stored.
   */
  @Prop({ type: [CustomPlaceSchema], default: [] })
  customPlaces: CustomPlace[];

  /** Set automatically by Mongoose (timestamps). */
  createdAt: Date;
}

export type TripDocument = HydratedDocument<Trip>;

export const TripSchema = SchemaFactory.createForClass(Trip);

// Supports GET /trips: "my trips, newest first".
TripSchema.index({ userId: 1, createdAt: -1 });
