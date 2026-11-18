import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

@Schema({ timestamps: { createdAt: true, updatedAt: false } })
export class User {
  /** Stored lowercase + trimmed; unique index makes duplicates impossible at DB level. */
  @Prop({ required: true, unique: true, lowercase: true, trim: true })
  email: string;

  /** bcrypt hash only. Never store or return the plain-text password. */
  @Prop({ required: true })
  passwordHash: string;

  /** Set automatically by Mongoose (timestamps). */
  createdAt: Date;
}

export type UserDocument = HydratedDocument<User>;

export const UserSchema = SchemaFactory.createForClass(User);
