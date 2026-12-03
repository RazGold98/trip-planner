import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Schema as MongooseSchema, Types } from 'mongoose';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';

@Schema({ _id: false })
export class SearchPlanQuery {
  @Prop({ type: String, required: true, enum: TRIP_INTERESTS })
  interest: TripInterest;

  @Prop({ required: true, maxlength: 80 })
  query: string;
}
const SearchPlanQuerySchema = SchemaFactory.createForClass(SearchPlanQuery);

/**
 * The LLM's search plan for a trip: search texts only (never Google content).
 * Reused while the trip inputs that shape it (inputHash) are unchanged.
 */
@Schema({ collection: 'search_plans' })
export class SearchPlan {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  tripId: Types.ObjectId;

  /** Empty until a generation succeeds. */
  @Prop({ type: [SearchPlanQuerySchema], default: [] })
  queries: SearchPlanQuery[];

  /** Hash of destination, hotel, interests, purposes and the prompt version. '' = none yet. */
  @Prop({ default: '' })
  inputHash: string;

  /** When the stored queries were generated. */
  @Prop()
  createdAt?: Date;

  /** Last generation attempt (success or not): at most one per minute per trip. */
  @Prop({ required: true })
  lastAttemptAt: Date;
}

export type SearchPlanDocument = HydratedDocument<SearchPlan>;
export const SearchPlanSchema = SchemaFactory.createForClass(SearchPlan);
SearchPlanSchema.index({ tripId: 1 }, { unique: true });
