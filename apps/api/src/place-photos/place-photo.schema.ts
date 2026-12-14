import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

/** A "no photo" answer is looked up again after 30 days (new Commons photos appear). */
export const NONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** A found photo is checked again after 180 days (it may be deleted or relicensed). */
export const WIKIMEDIA_REVALIDATE_MS = 180 * 24 * 60 * 60 * 1000;

/**
 * Wikimedia lookups per Google place ID (place IDs may be stored indefinitely). Only our
 * own data and freely licensed Wikimedia data are stored: never a name, coordinates or
 * photo from Google. source 'none': we looked and found no confident match.
 */
@Schema({ collection: 'place_photos', versionKey: false })
export class PlacePhoto {
  @Prop({ required: true })
  placeId: string;

  @Prop({ required: true, enum: ['wikimedia', 'none'] })
  source: 'wikimedia' | 'none';

  @Prop() fileTitle?: string;
  @Prop() thumbUrl?: string;
  @Prop() width?: number;
  @Prop() height?: number;
  @Prop() author?: string;
  @Prop() license?: string;
  @Prop({ type: String }) licenseUrl?: string | null;
  @Prop() filePageUrl?: string;

  @Prop({ required: true })
  checkedAt: Date;
}

export type PlacePhotoDocument = HydratedDocument<PlacePhoto>;

export const PlacePhotoSchema = SchemaFactory.createForClass(PlacePhoto);
PlacePhotoSchema.index({ placeId: 1 }, { unique: true });
