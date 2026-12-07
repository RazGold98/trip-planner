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

/** Place ids remembered per conversation (ids only, never names or other Google data). */
export const MEMORY_MAX_PLACE_IDS = 10;
export const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{1,300}$/;

/** What a conversation remembers: its last messages and the place ids it talked about. */
export type MemoryState = { messages: MemoryMessage[]; placeIds: string[] };

/**
 * The newest ids first, then the older ones: valid ids only, no repeats, at most
 * MEMORY_MAX_PLACE_IDS.
 */
export function mergePlaceIds(newest: readonly string[], older: readonly string[]): string[] {
  const ids: string[] = [];
  for (const id of [...newest, ...older]) {
    if (ids.length >= MEMORY_MAX_PLACE_IDS) break;
    if (typeof id === 'string' && PLACE_ID_PATTERN.test(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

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
  abstract load(chatId: number, userId: string, tripId: string): Promise<MemoryState>;
  /** Adds messages and replaces the remembered place ids (the caller merged them). */
  abstract append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
    placeIds?: readonly string[],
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

  /** Place ids only (allowed to store), newest first, at most MEMORY_MAX_PLACE_IDS. */
  @Prop({
    type: [{ type: String, maxlength: 300, match: PLACE_ID_PATTERN }],
    default: [],
    validate: {
      validator: (ids: string[]) => ids.length <= MEMORY_MAX_PLACE_IDS,
      message: 'Too many place ids',
    },
  })
  placeIds: string[];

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

  async load(chatId: number, userId: string, tripId: string): Promise<MemoryState> {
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
    return {
      messages: (doc?.messages ?? []).map(({ role, text }) => ({ role, text })),
      placeIds: mergePlaceIds(doc?.placeIds ?? [], []),
    };
  }

  async append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
    placeIds: readonly string[] = [],
  ): Promise<void> {
    const clean = messages.map(({ role, text }) => ({ role, text: sanitizeMemoryText(text) }));
    const ids = mergePlaceIds(placeIds, []);
    const expiresAt = new Date(this.now().getTime() + MEMORY_TTL_MS);
    const user = new Types.ObjectId(userId);
    const trip = new Types.ObjectId(tripId);
    // Same user and trip, not expired: add and keep the last few.
    const added = await this.model
      .updateOne(
        { chatId, userId: user, tripId: trip, expiresAt: { $gt: this.now() } },
        {
          $push: { messages: { $each: clean, $slice: -MEMORY_MAX_MESSAGES } },
          $set: { expiresAt, placeIds: ids },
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
            placeIds: ids,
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
    {
      userId: string;
      tripId: string;
      messages: MemoryMessage[];
      placeIds: string[];
      expiresAt: number;
    }
  >();
  now: () => Date = () => new Date();

  async load(chatId: number, userId: string, tripId: string): Promise<MemoryState> {
    const entry = this.chats.get(chatId);
    const empty = { messages: [], placeIds: [] };
    if (!entry || entry.userId !== userId || entry.tripId !== tripId) return empty;
    if (entry.expiresAt <= this.now().getTime()) return empty;
    return { messages: entry.messages.map((m) => ({ ...m })), placeIds: [...entry.placeIds] };
  }

  async append(
    chatId: number,
    userId: string,
    tripId: string,
    messages: readonly MemoryMessage[],
    placeIds: readonly string[] = [],
  ): Promise<void> {
    const previous = (await this.load(chatId, userId, tripId)).messages;
    const clean = messages.map(({ role, text }) => ({ role, text: sanitizeMemoryText(text) }));
    this.chats.set(chatId, {
      userId,
      tripId,
      messages: [...previous, ...clean].slice(-MEMORY_MAX_MESSAGES),
      placeIds: mergePlaceIds(placeIds, []),
      expiresAt: this.now().getTime() + MEMORY_TTL_MS,
    });
  }

  async reset(chatId: number): Promise<void> {
    this.chats.delete(chatId);
  }
}
