import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { TelegramLink, TelegramLinkToken } from './telegram-link.schema';

export const LINK_TOKEN_TTL_SECONDS = 10 * 60;
/** 24 random bytes = 32 base64url characters (Telegram allows 64 in a start payload). */
const LINK_TOKEN_BYTES = 24;
export const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Links website users to Telegram chats with one-time tokens. */
@Injectable()
export class TelegramLinkService {
  constructor(
    @InjectModel(TelegramLink.name) private readonly links: Model<TelegramLink>,
    @InjectModel(TelegramLinkToken.name) private readonly tokens: Model<TelegramLinkToken>,
  ) {}

  /** A new one-time token for the user (only its hash is stored). */
  async createToken(userId: string): Promise<{ token: string; expiresInSeconds: number }> {
    const token = randomBytes(LINK_TOKEN_BYTES).toString('base64url');
    await this.tokens.create({
      tokenHash: hashLinkToken(token),
      userId: new Types.ObjectId(userId),
      expiresAt: new Date(Date.now() + LINK_TOKEN_TTL_SECONDS * 1000),
    });
    return { token, expiresInSeconds: LINK_TOKEN_TTL_SECONDS };
  }

  /**
   * Uses a token (once, before it expires) and links its user to `chatId`. A chat that
   * was linked to another user now belongs to this one. Null when the token is not valid.
   */
  async consumeToken(token: string, chatId: number): Promise<string | null> {
    if (!LINK_TOKEN_PATTERN.test(token)) return null;
    const now = new Date();
    const used = await this.tokens
      .findOneAndUpdate(
        { tokenHash: hashLinkToken(token), usedAt: { $exists: false }, expiresAt: { $gt: now } },
        { $set: { usedAt: now } },
        { new: true },
      )
      .lean()
      .exec();
    if (!used) return null;
    const userId = String(used.userId);
    await this.link(userId, chatId);
    return userId;
  }

  async link(userId: string, chatId: number): Promise<void> {
    const user = new Types.ObjectId(userId);
    // One chat belongs to one user: take it away from anyone else first.
    await this.links.deleteMany({ chatId, userId: { $ne: user } }).exec();
    try {
      await this.upsert(user, chatId);
    } catch (err) {
      // Two links at once can meet on a unique index: the second try sees the first.
      if ((err as { code?: number }).code !== 11000) throw err;
      await this.links.deleteMany({ chatId, userId: { $ne: user } }).exec();
      await this.upsert(user, chatId);
    }
  }

  private async upsert(userId: Types.ObjectId, chatId: number): Promise<void> {
    await this.links
      .updateOne(
        { userId },
        { $set: { userId, chatId, linkedAt: new Date() } },
        { upsert: true, runValidators: true },
      )
      .exec();
  }

  async chatFor(userId: string): Promise<number | null> {
    const link = await this.links
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean()
      .exec();
    return link?.chatId ?? null;
  }

  async userFor(chatId: number): Promise<string | null> {
    const link = await this.links.findOne({ chatId }).lean().exec();
    return link ? String(link.userId) : null;
  }

  /** The chat's user and remembered trip (unchecked: validate it against the user's trips). */
  async linkOf(chatId: number): Promise<{ userId: string; selectedTripId: string | null } | null> {
    const link = await this.links.findOne({ chatId }).lean().exec();
    if (!link) return null;
    return {
      userId: String(link.userId),
      selectedTripId: link.selectedTripId ? String(link.selectedTripId) : null,
    };
  }

  /** Remembers the trip the user chose (the caller has checked that it is theirs). */
  async selectTrip(userId: string, tripId: string): Promise<void> {
    await this.links
      .updateOne(
        { userId: new Types.ObjectId(userId) },
        { $set: { selectedTripId: new Types.ObjectId(tripId) } },
      )
      .exec();
  }

  async unlinkUser(userId: string): Promise<void> {
    await this.links.deleteOne({ userId: new Types.ObjectId(userId) }).exec();
  }

  async unlinkChat(chatId: number): Promise<void> {
    await this.links.deleteOne({ chatId }).exec();
  }
}
