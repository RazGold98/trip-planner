import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, Schema as MongooseSchema, Types } from 'mongoose';
import { capReachedWarning, type OncePerDayWarning, utcDay } from '../common/daily-warning';
import { readLlmConfig } from '../llm/llm.config';

/** Agent messages (free-text questions) per user per day. */
export const USER_DAILY_MESSAGES = 20;
/** Counters are removed this long after they were created (the day is long over by then). */
const USAGE_TTL_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * The per-user daily count. The day is the calendar day in TELEGRAM_DEFAULT_TIMEZONE
 * (default Asia/Jerusalem), the same day the bot's "היום" uses.
 */
export abstract class AgentUsageStore {
  /** Counts one message; false when the user already sent `limit` today. */
  abstract consume(userId: string, day: string, limit: number): Promise<boolean>;
}

/** telegram_agent_usage: one counter per user and day, removed by a TTL index. */
@Schema({ collection: 'telegram_agent_usage', versionKey: false })
export class TelegramAgentUsage {
  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  /** "YYYY-MM-DD" in TELEGRAM_DEFAULT_TIMEZONE. */
  @Prop({ required: true })
  day: string;

  @Prop({ required: true, min: 0 })
  count: number;

  @Prop({ required: true })
  expiresAt: Date;
}
export const TelegramAgentUsageSchema = SchemaFactory.createForClass(TelegramAgentUsage);
TelegramAgentUsageSchema.index({ userId: 1, day: 1 }, { unique: true });
TelegramAgentUsageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const isDuplicateKey = (err: unknown) => (err as { code?: number })?.code === 11000;

@Injectable()
export class MongoAgentUsageStore extends AgentUsageStore {
  constructor(
    @InjectModel(TelegramAgentUsage.name) private readonly model: Model<TelegramAgentUsage>,
  ) {
    super();
  }

  async consume(userId: string, day: string, limit: number): Promise<boolean> {
    // One atomic step: +1 only while under the limit. At the limit the filter matches
    // nothing, the upsert tries a second document for the same user and day, and the
    // unique index refuses it. A refusal can also be two first messages at once, so
    // try once more before saying no.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await this.model
          .updateOne(
            { userId: new Types.ObjectId(userId), day, count: { $lt: limit } },
            {
              $inc: { count: 1 },
              $setOnInsert: { expiresAt: new Date(Date.now() + USAGE_TTL_MS) },
            },
            { upsert: true },
          )
          .exec();
        return true;
      } catch (err) {
        if (!isDuplicateKey(err)) throw err;
      }
    }
    return false;
  }
}

export class InMemoryAgentUsageStore extends AgentUsageStore {
  private readonly counts = new Map<string, number>();

  async consume(userId: string, day: string, limit: number): Promise<boolean> {
    const key = `${userId}|${day}`;
    const used = this.counts.get(key) ?? 0;
    if (used >= limit) return false;
    this.counts.set(key, used + 1);
    return true;
  }
}

export const BOT_QUOTA_REACHED_MESSAGE = 'Bot LLM quota reached for today';

/**
 * LLM_BOT_MAX_REQUESTS_PER_DAY (default 200): every LLM call of the Telegram agent, on
 * top of the app-wide LLM_MAX_REQUESTS_PER_DAY. In memory, per UTC day, like the other
 * LLM and Google caps (a cost guard for one server; resets on restart).
 */
@Injectable()
export class LlmBotQuotaService {
  private readonly maxPerDay: number;
  private day = '';
  private count = 0;
  /** Tests set the clock. */
  now: () => Date = () => new Date();

  private readonly reached: OncePerDayWarning;

  constructor(config: ConfigService) {
    this.maxPerDay = readLlmConfig(config).botMaxRequestsPerDay;
    this.reached = capReachedWarning('LLM_BOT_MAX_REQUESTS_PER_DAY', this.maxPerDay);
  }

  /** Call right before each LLM call of the agent. Throws 503 when today's cap is used up. */
  consume(): void {
    this.rollOver();
    if (this.count >= this.maxPerDay) {
      this.reached.warn(this.day);
      throw new ServiceUnavailableException(BOT_QUOTA_REACHED_MESSAGE);
    }
    this.count += 1;
  }

  get used(): number {
    this.rollOver();
    return this.count;
  }

  get limit(): number {
    return this.maxPerDay;
  }

  private rollOver(): void {
    const today = utcDay(this.now());
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
  }
}
