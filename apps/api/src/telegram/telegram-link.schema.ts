import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Schema as MongooseSchema, Types } from 'mongoose';

/** A website user linked to their private Telegram chat: one chat per user, one user per chat. */
@Schema({ collection: 'telegram_links' })
export class TelegramLink {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  /** Telegram's chat id (a private chat: the same as the Telegram user's id). */
  @Prop({ required: true })
  chatId: number;

  @Prop({ required: true })
  linkedAt: Date;

  /**
   * The trip the bot talks about (chosen in the bot, or the last one sent from the website).
   * Only a pointer: checked against the user's trips every time; a stale one is ignored.
   */
  @Prop({ type: MongooseSchema.Types.ObjectId })
  selectedTripId?: Types.ObjectId;
}
export const TelegramLinkSchema = SchemaFactory.createForClass(TelegramLink);
TelegramLinkSchema.index({ userId: 1 }, { unique: true });
TelegramLinkSchema.index({ chatId: 1 }, { unique: true });

/**
 * A one-time link token from "הטיול מוכן". Only its SHA-256 hash is stored; the token
 * itself is in the t.me link only. MongoDB deletes it after expiresAt (TTL index).
 */
@Schema({ collection: 'telegram_link_tokens' })
export class TelegramLinkToken {
  @Prop({ required: true })
  tokenHash: string;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ required: true })
  expiresAt: Date;

  @Prop()
  usedAt?: Date;
}
export const TelegramLinkTokenSchema = SchemaFactory.createForClass(TelegramLinkToken);
TelegramLinkTokenSchema.index({ tokenHash: 1 }, { unique: true });
TelegramLinkTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
