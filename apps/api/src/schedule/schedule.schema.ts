import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

/**
 * One planned stop. ONLY our own data and the Google place ID (which Google allows
 * storing): never a name, address, category, photo, rating or coordinates.
 */
@Schema({ _id: false })
export class ScheduleItem {
  /** Server-generated UUID. */
  @Prop({ required: true })
  itemId: string;

  @Prop({ required: true, maxlength: 300 })
  placeId: string;

  /** 0-based day of the trip. */
  @Prop({ required: true, min: 0 })
  dayIndex: number;

  /** 0..n-1 within the day (normalized by the server). */
  @Prop({ required: true, min: 0 })
  order: number;

  /** "HH:mm", optional. */
  @Prop()
  time?: string;

  /** Plain text, at most 200 characters, optional. */
  @Prop({ maxlength: 200 })
  note?: string;
}
const ScheduleItemSchema = SchemaFactory.createForClass(ScheduleItem);

/** The trip's day-by-day plan: one document per trip. */
@Schema({ collection: 'trip_schedules' })
export class TripSchedule {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  tripId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  ownerId: Types.ObjectId;

  /** Starts at 1 on the first save, +1 on every save (optimistic concurrency). */
  @Prop({ required: true, min: 1 })
  version: number;

  @Prop({ type: [ScheduleItemSchema], default: [] })
  items: ScheduleItem[];

  @Prop({ required: true })
  updatedAt: Date;
}

export type TripScheduleDocument = HydratedDocument<TripSchedule>;
export const TripScheduleSchema = SchemaFactory.createForClass(TripSchedule);
TripScheduleSchema.index({ tripId: 1 }, { unique: true });
