import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';

export const SCHEDULE_ITEM_KINDS = ['place', 'block'] as const;
export type ScheduleItemKind = (typeof SCHEDULE_ITEM_KINDS)[number];

/** Non-place blocks: user data only, no Google content. */
export const BLOCK_TYPES = ['AIRPORT_ARRIVAL', 'REST', 'NAP', 'CUSTOM'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/**
 * One planned stop: a Google place (by id only) or a block of the user's own (arrival,
 * rest, nap, or a custom title). ONLY our own data and the Google place ID (which Google
 * allows storing): never a name, address, category, photo, rating or coordinates.
 * Items saved before blocks existed have no `kind` and are places.
 */
@Schema({ _id: false })
export class ScheduleItem {
  /** Server-generated UUID. */
  @Prop({ required: true })
  itemId: string;

  /** 'place' or 'block'; missing on older items (= 'place'). */
  @Prop({ type: String, enum: SCHEDULE_ITEM_KINDS })
  kind?: ScheduleItemKind;

  /** Places only. */
  @Prop({ type: String, maxlength: 300 })
  placeId?: string;

  /** Blocks only. */
  @Prop({ type: String, enum: BLOCK_TYPES })
  blockType?: BlockType;

  /** CUSTOM blocks only: the user's title (plain text, at most 40 characters). */
  @Prop({ type: String, maxlength: 40 })
  title?: string;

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
