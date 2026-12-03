import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema } from 'mongoose';
import type { DestinationImage } from './destination-image.types';

/** A found photo is looked up again after 30 days; "no photo" after 3 days. */
export const POSITIVE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const NEGATIVE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Cached Wikimedia lookups per destination. Only freely licensed Wikimedia data
 * (image URL, size, author, license) is stored; nothing from Google.
 * MongoDB deletes a document once expiresAt has passed (TTL index below).
 */
@Schema({ collection: 'destination_images' })
export class DestinationImageCache {
  /** Normalized "city|country" (lower case, trimmed). */
  @Prop({ required: true })
  key: string;

  /** Selection-rules version; an entry from older rules is looked up again. */
  @Prop({ default: 1 })
  version: number;

  /** null = we looked and found no suitable photo (negative cache). */
  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  image: DestinationImage | null;

  @Prop({ required: true })
  fetchedAt: Date;

  @Prop({ required: true })
  expiresAt: Date;
}

export type DestinationImageCacheDocument = HydratedDocument<DestinationImageCache>;

export const DestinationImageCacheSchema = SchemaFactory.createForClass(DestinationImageCache);
DestinationImageCacheSchema.index({ key: 1 }, { unique: true });
DestinationImageCacheSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
