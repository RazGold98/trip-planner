import { Injectable } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, Schema as MongooseSchema, Types } from 'mongoose';

/** The last messages kept per chat (user text + the agent's final answer, no tool data). */
export const MEMORY_MAX_MESSAGES = 6;
/** The memory is forgotten this long after the last message. */
export const MEMORY_TTL_MS = 30 * 60 * 1000;
/** Each stored message is cut to this many characters. */
export const MEMORY_MAX_CHARS = 1000;

export type MemoryMessage = { role: 'user' | 'assistant'; text: string };

/** Plain text for storage: no control or direction characters, at most MEMORY_MAX_CHARS. */
export function sanitizeMemoryText(text: string): string {
  const clean = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return Array.from(clean).slice(0, MEMORY_MAX_CHARS).join('');
}

/** Short conversation memory per chat. Bound to the user and trip: another one starts fresh. */
export abstract class AgentMemoryStore {
  abstract load(chatId: number, userId: string, tripId: string): Promise<MemoryMessage[]>;
  abstract append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
  ): Promise<void>;
  abstract reset(chatId: number): Promise<void>;
}

@Schema({ _id: false })
export class AgentMemoryMessage {
  @Prop({ type: String, enum: ['user', 'assistant'], required: true })
  role: 'user' | 'assistant';

  @Prop({ required: true, maxlength: MEMORY_MAX_CHARS })
  text: string;
}
const AgentMemoryMessageSchema = SchemaFactory.createForClass(AgentMemoryMessage);

/**
 * telegram_agent_memory: one document per chat, removed by a TTL index 30 minutes after
 * the last message. Only the user's own text and the agent's final answers.
 */
@Schema({ collection: 'telegram_agent_memory', versionKey: false })
export class TelegramAgentMemory {
  @Prop({ required: true })
  chatId: number;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  tripId: Types.ObjectId;

  @Prop({ type: [AgentMemoryMessageSchema], default: [] })
  messages: AgentMemoryMessage[];

  @Prop({ required: true })
  expiresAt: Date;
}
export const TelegramAgentMemorySchema = SchemaFactory.createForClass(TelegramAgentMemory);
TelegramAgentMemorySchema.index({ chatId: 1 }, { unique: true });
TelegramAgentMemorySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

@Injectable()
export class MongoAgentMemoryStore extends AgentMemoryStore {
  /** Tests set the clock. */
  now: () => Date = () => new Date();

  constructor(
    @InjectModel(TelegramAgentMemory.name) private readonly model: Model<TelegramAgentMemory>,
  ) {
    super();
  }

  async load(chatId: number, userId: string, tripId: string): Promise<MemoryMessage[]> {
    // MongoDB removes expired documents about once a minute: skip them here too.
    const doc = await this.model
      .findOne({
        chatId,
        userId: new Types.ObjectId(userId),
        tripId: new Types.ObjectId(tripId),
        expiresAt: { $gt: this.now() },
      })
      .lean()
      .exec();
    return (doc?.messages ?? []).map(({ role, text }) => ({ role, text }));
  }

  async append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
  ): Promise<void> {
    const clean = messages.map(({ role, text }) => ({ role, text: sanitizeMemoryText(text) }));
    const expiresAt = new Date(this.now().getTime() + MEMORY_TTL_MS);
    const user = new Types.ObjectId(userId);
    const trip = new Types.ObjectId(tripId);
    // Same user and trip, not expired: add and keep the last few.
    const added = await this.model
      .updateOne(
        { chatId, userId: user, tripId: trip, expiresAt: { $gt: this.now() } },
        {
          $push: { messages: { $each: clean, $slice: -MEMORY_MAX_MESSAGES } },
          $set: { expiresAt },
        },
      )
      .exec();
    if (added.matchedCount > 0) return;
    // Otherwise start over (new chat, other trip or user, or expired).
    await this.model
      .updateOne(
        { chatId },
        {
          $set: {
            chatId,
            userId: user,
            tripId: trip,
            messages: clean.slice(-MEMORY_MAX_MESSAGES),
            expiresAt,
          },
        },
        { upsert: true, runValidators: true },
      )
      .exec();
  }

  async reset(chatId: number): Promise<void> {
    await this.model.deleteOne({ chatId }).exec();
  }
}

/** Process memory (tests and the eval script). */
export class InMemoryAgentMemoryStore extends AgentMemoryStore {
  private readonly chats = new Map<
    number,
    { userId: string; tripId: string; messages: MemoryMessage[]; expiresAt: number }
  >();
  now: () => Date = () => new Date();

  async load(chatId: number, userId: string, tripId: string): Promise<MemoryMessage[]> {
    const entry = this.chats.get(chatId);
    if (!entry || entry.userId !== userId || entry.tripId !== tripId) return [];
    if (entry.expiresAt <= this.now().getTime()) return [];
    return entry.messages.map((m) => ({ ...m }));
  }

  async append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
  ): Promise<void> {
    const previous = await this.load(chatId, userId, tripId);
    const clean = messages.map(({ role, text }) => ({ role, text: sanitizeMemoryText(text) }));
    this.chats.set(chatId, {
      userId,
      tripId,
      messages: [...previous, ...clean].slice(-MEMORY_MAX_MESSAGES),
      expiresAt: this.now().getTime() + MEMORY_TTL_MS,
    });
  }

  async reset(chatId: number): Promise<void> {
    this.chats.delete(chatId);
  }
}
