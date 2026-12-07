import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectModel, Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Model, Schema as MongooseSchema, Types } from 'mongoose';
import { MAX_ITEMS_PER_DAY, MAX_SCHEDULE_ITEMS } from '../schedule/dto/save-schedule.dto';
import type { AgentScheduleItem } from './agent-data';

/**
 * Schedule changes the agent PROPOSES. Nothing changes until the user taps "אשר ✓". The
 * proposal stores ids, integers and times only (plus the short note, the user's request):
 * never a place name or other Google content.
 */

/** A proposal can be approved for this long (also the TTL index). */
export const PROPOSAL_TTL_MS = 15 * 60 * 1000;
export const PROPOSAL_ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;

export type ProposalOperation = 'add' | 'move' | 'remove';
export type ProposalStatus =
  'pending' | 'applying' | 'applied' | 'cancelled' | 'expired' | 'failed';
const STATUSES: ProposalStatus[] = [
  'pending',
  'applying',
  'applied',
  'cancelled',
  'expired',
  'failed',
];

/**
 * "applying" longer than this means the process stopped between the claim and the save:
 * the proposal is expired on the next tap (a real save takes well under a second).
 */
export const APPLYING_STUCK_MS = 30 * 1000;

export type AddPayload = { placeId: string; dayIndex: number; time?: string; note?: string };
export type MovePayload = {
  itemId: string;
  toDayIndex: number;
  time?: string;
  toPosition?: number;
};
export type RemovePayload = { itemId: string };

export type ProposalChange =
  | { operation: 'add'; payload: AddPayload }
  | { operation: 'move'; payload: MovePayload }
  | { operation: 'remove'; payload: RemovePayload };

/** Who and what a new proposal is for (the change itself comes from a tool). */
export type NewProposal = ProposalChange & {
  chatId: number;
  userId: string;
  tripId: string;
  baseScheduleVersion: number;
};

export type Proposal = NewProposal & {
  proposalId: string;
  status: ProposalStatus;
  createdAt: Date;
  /** Every status change sets it (finds proposals stuck in "applying"). */
  updatedAt: Date;
  /** The Telegram message with the preview and its buttons, once sent. */
  messageId?: number;
};

/** 12 random bytes as base64url: 16 characters, not guessable. */
export function newProposalId(): string {
  return randomBytes(12).toString('base64url');
}

/** "p:ok:<id>" / "p:no:<id>" (21 bytes, well under Telegram's 64). */
export function proposalCallbackData(answer: 'ok' | 'no', proposalId: string): string {
  return `p:${answer}:${proposalId}`;
}

export function parseProposalCallback(
  data: string,
): { answer: 'ok' | 'no'; proposalId: string } | null {
  const match = /^p:(ok|no):([A-Za-z0-9_-]{16})$/.exec(data);
  return match ? { answer: match[1] as 'ok' | 'no', proposalId: match[2] } : null;
}

export abstract class ProposalStore {
  /** Saves a new pending proposal; the chat's previous pending one is cancelled. */
  abstract create(proposal: NewProposal): Promise<Proposal>;
  abstract find(proposalId: string): Promise<Proposal | null>;
  /**
   * Atomically moves a fresh (younger than PROPOSAL_TTL_MS) pending proposal of this chat
   * and user to `to`. Null when there is none: wrong chat or user, already handled, expired.
   */
  abstract claim(
    proposalId: string,
    chatId: number,
    userId: string,
    to: 'applying' | 'cancelled',
  ): Promise<Proposal | null>;
  abstract setStatus(proposalId: string, status: ProposalStatus): Promise<void>;
  /** Cancels the chat's pending proposals; returns them (their messages lose the buttons). */
  abstract cancelPending(chatId: number): Promise<Proposal[]>;
  /** The preview message of a proposal (its buttons are removed when it is superseded). */
  abstract setMessageId(proposalId: string, messageId: number): Promise<void>;
  /**
   * Atomically marks expired a proposal of this chat and user that is "applying" for
   * longer than APPLYING_STUCK_MS. True when it did.
   */
  abstract expireIfStuck(proposalId: string, chatId: number, userId: string): Promise<boolean>;
}

@Schema({ _id: false })
export class ProposalPayload {
  @Prop({ type: String, maxlength: 300 })
  placeId?: string;

  @Prop({ type: String, maxlength: 36 })
  itemId?: string;

  @Prop({ type: Number, min: 0, max: 365 })
  dayIndex?: number;

  @Prop({ type: Number, min: 0, max: 365 })
  toDayIndex?: number;

  @Prop({ type: Number, min: 0, max: 1000 })
  toPosition?: number;

  @Prop({ type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ })
  time?: string;

  /** The user's own note for an added place (plain text, at most 200 characters). */
  @Prop({ type: String, maxlength: 200 })
  note?: string;
}
const ProposalPayloadSchema = SchemaFactory.createForClass(ProposalPayload);

/** telegram_agent_proposals: removed by a TTL index 15 minutes after creation. */
@Schema({ collection: 'telegram_agent_proposals', versionKey: false })
export class TelegramAgentProposal {
  @Prop({ required: true })
  proposalId: string;

  @Prop({ required: true })
  chatId: number;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  userId: Types.ObjectId;

  @Prop({ type: MongooseSchema.Types.ObjectId, required: true })
  tripId: Types.ObjectId;

  @Prop({ type: String, enum: ['add', 'move', 'remove'], required: true })
  operation: ProposalOperation;

  @Prop({ type: ProposalPayloadSchema, required: true })
  payload: ProposalPayload;

  @Prop({ required: true, min: 0 })
  baseScheduleVersion: number;

  @Prop({ type: String, enum: STATUSES, required: true })
  status: ProposalStatus;

  @Prop({ required: true })
  createdAt: Date;

  @Prop({ required: true })
  updatedAt: Date;

  /** Telegram message id of the preview (a number, no content). */
  @Prop({ type: Number })
  messageId?: number;
}
export const TelegramAgentProposalSchema = SchemaFactory.createForClass(TelegramAgentProposal);
TelegramAgentProposalSchema.index({ proposalId: 1 }, { unique: true });
TelegramAgentProposalSchema.index({ chatId: 1, status: 1 });
TelegramAgentProposalSchema.index({ createdAt: 1 }, { expireAfterSeconds: PROPOSAL_TTL_MS / 1000 });

type StoredProposal = Omit<TelegramAgentProposal, 'userId' | 'tripId'> & {
  userId: Types.ObjectId;
  tripId: Types.ObjectId;
};

/** Only the payload fields of the operation (no unknown keys reach the database). */
function cleanPayload(change: ProposalChange): ProposalPayload {
  const p = change.payload as Record<string, unknown>;
  const keys: Record<ProposalOperation, string[]> = {
    add: ['placeId', 'dayIndex', 'time', 'note'],
    move: ['itemId', 'toDayIndex', 'time', 'toPosition'],
    remove: ['itemId'],
  };
  return Object.fromEntries(
    keys[change.operation].filter((key) => p[key] !== undefined).map((key) => [key, p[key]]),
  ) as ProposalPayload;
}

function fromStored(doc: StoredProposal): Proposal {
  return {
    proposalId: doc.proposalId,
    chatId: doc.chatId,
    userId: String(doc.userId),
    tripId: String(doc.tripId),
    operation: doc.operation,
    payload: { ...doc.payload },
    baseScheduleVersion: doc.baseScheduleVersion,
    status: doc.status,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt ?? doc.createdAt,
    ...(typeof doc.messageId === 'number' ? { messageId: doc.messageId } : {}),
  } as Proposal;
}

@Injectable()
export class MongoProposalStore extends ProposalStore {
  /** Tests set the clock. */
  now: () => Date = () => new Date();

  constructor(
    @InjectModel(TelegramAgentProposal.name)
    private readonly model: Model<TelegramAgentProposal>,
  ) {
    super();
  }

  async create(proposal: NewProposal): Promise<Proposal> {
    await this.cancelPending(proposal.chatId);
    const doc = {
      proposalId: newProposalId(),
      chatId: proposal.chatId,
      userId: new Types.ObjectId(proposal.userId),
      tripId: new Types.ObjectId(proposal.tripId),
      operation: proposal.operation,
      payload: cleanPayload(proposal),
      baseScheduleVersion: proposal.baseScheduleVersion,
      status: 'pending' as const,
      createdAt: this.now(),
      updatedAt: this.now(),
    };
    await this.model.create(doc);
    return fromStored(doc);
  }

  async find(proposalId: string): Promise<Proposal | null> {
    if (!PROPOSAL_ID_PATTERN.test(proposalId)) return null;
    const doc = await this.model.findOne({ proposalId }).lean().exec();
    return doc ? fromStored(doc as StoredProposal) : null;
  }

  async claim(
    proposalId: string,
    chatId: number,
    userId: string,
    to: 'applying' | 'cancelled',
  ): Promise<Proposal | null> {
    if (!PROPOSAL_ID_PATTERN.test(proposalId) || !Types.ObjectId.isValid(userId)) return null;
    // One atomic step: only one of two taps finds it still pending.
    const doc = await this.model
      .findOneAndUpdate(
        {
          proposalId,
          chatId,
          userId: new Types.ObjectId(userId),
          status: 'pending',
          createdAt: { $gt: new Date(this.now().getTime() - PROPOSAL_TTL_MS) },
        },
        { $set: { status: to, updatedAt: this.now() } },
        { new: true, lean: true },
      )
      .exec();
    return doc ? fromStored(doc as StoredProposal) : null;
  }

  async setStatus(proposalId: string, status: ProposalStatus): Promise<void> {
    await this.model.updateOne({ proposalId }, { $set: { status, updatedAt: this.now() } }).exec();
  }

  async cancelPending(chatId: number): Promise<Proposal[]> {
    const pending = await this.model.find({ chatId, status: 'pending' }).lean().exec();
    const cancelled: Proposal[] = [];
    for (const doc of pending) {
      // One by one, atomically: a proposal approved meanwhile is not reported.
      const updated = await this.model
        .findOneAndUpdate(
          { proposalId: doc.proposalId, status: 'pending' },
          { $set: { status: 'cancelled', updatedAt: this.now() } },
          { new: true, lean: true },
        )
        .exec();
      if (updated) cancelled.push(fromStored(updated as StoredProposal));
    }
    return cancelled;
  }

  async setMessageId(proposalId: string, messageId: number): Promise<void> {
    await this.model.updateOne({ proposalId }, { $set: { messageId } }).exec();
  }

  async expireIfStuck(proposalId: string, chatId: number, userId: string): Promise<boolean> {
    if (!PROPOSAL_ID_PATTERN.test(proposalId) || !Types.ObjectId.isValid(userId)) return false;
    const result = await this.model
      .updateOne(
        {
          proposalId,
          chatId,
          userId: new Types.ObjectId(userId),
          status: 'applying',
          updatedAt: { $lt: new Date(this.now().getTime() - APPLYING_STUCK_MS) },
        },
        { $set: { status: 'expired', updatedAt: this.now() } },
      )
      .exec();
    return result.modifiedCount > 0;
  }
}

/** Process memory (unit tests and the eval script). */
export class InMemoryProposalStore extends ProposalStore {
  readonly proposals = new Map<string, Proposal>();
  now: () => Date = () => new Date();

  async create(proposal: NewProposal): Promise<Proposal> {
    await this.cancelPending(proposal.chatId);
    const saved = {
      ...proposal,
      payload: cleanPayload(proposal),
      proposalId: newProposalId(),
      status: 'pending',
      createdAt: this.now(),
      updatedAt: this.now(),
    } as Proposal;
    this.proposals.set(saved.proposalId, saved);
    return { ...saved };
  }

  async find(proposalId: string): Promise<Proposal | null> {
    const found = this.proposals.get(proposalId);
    return found ? { ...found } : null;
  }

  async claim(
    proposalId: string,
    chatId: number,
    userId: string,
    to: 'applying' | 'cancelled',
  ): Promise<Proposal | null> {
    const found = this.proposals.get(proposalId);
    const fresh = found && this.now().getTime() - found.createdAt.getTime() < PROPOSAL_TTL_MS;
    if (!found || !fresh || found.status !== 'pending') return null;
    if (found.chatId !== chatId || found.userId !== userId) return null;
    found.status = to;
    found.updatedAt = this.now();
    return { ...found };
  }

  async setStatus(proposalId: string, status: ProposalStatus): Promise<void> {
    const found = this.proposals.get(proposalId);
    if (found) {
      found.status = status;
      found.updatedAt = this.now();
    }
  }

  async cancelPending(chatId: number): Promise<Proposal[]> {
    const cancelled: Proposal[] = [];
    for (const proposal of this.proposals.values()) {
      if (proposal.chatId === chatId && proposal.status === 'pending') {
        proposal.status = 'cancelled';
        proposal.updatedAt = this.now();
        cancelled.push({ ...proposal });
      }
    }
    return cancelled;
  }

  async setMessageId(proposalId: string, messageId: number): Promise<void> {
    const found = this.proposals.get(proposalId);
    if (found) found.messageId = messageId;
  }

  async expireIfStuck(proposalId: string, chatId: number, userId: string): Promise<boolean> {
    const found = this.proposals.get(proposalId);
    if (!found || found.status !== 'applying') return false;
    if (found.chatId !== chatId || found.userId !== userId) return false;
    if (this.now().getTime() - found.updatedAt.getTime() <= APPLYING_STUCK_MS) return false;
    found.status = 'expired';
    found.updatedAt = this.now();
    return true;
  }
}

export type ApplyError =
  | 'item_not_found'
  | 'place_already_in_schedule'
  | 'day_full'
  | 'schedule_full'
  | 'day_out_of_range'
  | 'nothing_to_change';

/** Where a timed item goes in a day: before the first item with a later time, else last. */
function timePosition(day: readonly AgentScheduleItem[], time: string | undefined): number {
  if (!time) return day.length;
  const index = day.findIndex((item) => item.time !== undefined && item.time > time);
  return index === -1 ? day.length : index;
}

/**
 * The whole schedule after the change (orders renumbered 0..n-1 per day), or why it
 * cannot be done. Pure: the same rules as the schedule service (a place once per trip,
 * MAX_ITEMS_PER_DAY, MAX_SCHEDULE_ITEMS).
 */
export function applyChange(
  current: readonly AgentScheduleItem[],
  change: ProposalChange,
  dayCount: number,
): { ok: true; items: AgentScheduleItem[] } | { ok: false; error: ApplyError } {
  const byDay = new Map<number, AgentScheduleItem[]>();
  for (const item of [...current].sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order)) {
    byDay.set(item.dayIndex, [...(byDay.get(item.dayIndex) ?? []), { ...item }]);
  }
  const day = (index: number) => byDay.get(index) ?? [];

  if (change.operation === 'add') {
    const { placeId, dayIndex, time, note } = change.payload;
    if (dayIndex < 0 || dayIndex >= dayCount) return { ok: false, error: 'day_out_of_range' };
    if (current.some((item) => item.kind === 'place' && item.placeId === placeId)) {
      return { ok: false, error: 'place_already_in_schedule' };
    }
    if (current.length >= MAX_SCHEDULE_ITEMS) return { ok: false, error: 'schedule_full' };
    if (day(dayIndex).length >= MAX_ITEMS_PER_DAY) return { ok: false, error: 'day_full' };
    const list = [...day(dayIndex)];
    const added: AgentScheduleItem = {
      kind: 'place',
      placeId,
      dayIndex,
      order: 0,
      ...(time ? { time } : {}),
      ...(note ? { note } : {}),
    };
    list.splice(timePosition(list, time), 0, added);
    byDay.set(dayIndex, list);
  } else {
    const item = current.find((i) => i.itemId === change.payload.itemId);
    if (!item) return { ok: false, error: 'item_not_found' };
    const from = day(item.dayIndex).filter((i) => i.itemId !== item.itemId);
    byDay.set(item.dayIndex, from);
    if (change.operation === 'move') {
      const { toDayIndex, time, toPosition } = change.payload;
      if (toDayIndex < 0 || toDayIndex >= dayCount) return { ok: false, error: 'day_out_of_range' };
      const target = [...day(toDayIndex)];
      if (toDayIndex !== item.dayIndex && target.length >= MAX_ITEMS_PER_DAY) {
        return { ok: false, error: 'day_full' };
      }
      const moved = { ...item, dayIndex: toDayIndex, ...(time ? { time } : {}) };
      const position =
        toPosition !== undefined
          ? Math.min(toPosition, target.length)
          : timePosition(target, moved.time);
      target.splice(position, 0, moved);
      byDay.set(toDayIndex, target);
    }
  }

  const items: AgentScheduleItem[] = [];
  for (const index of [...byDay.keys()].sort((a, b) => a - b)) {
    day(index).forEach((item, order) => items.push({ ...item, order }));
  }
  if (change.operation === 'move' && sameSchedule(current, items)) {
    return { ok: false, error: 'nothing_to_change' };
  }
  return { ok: true, items };
}

function sameSchedule(a: readonly AgentScheduleItem[], b: readonly AgentScheduleItem[]): boolean {
  const key = (items: readonly AgentScheduleItem[]) =>
    [...items]
      .sort((x, y) => x.dayIndex - y.dayIndex || x.order - y.order)
      .map((i) => `${i.itemId}|${i.dayIndex}|${i.order}|${i.time ?? ''}`)
      .join(',');
  return key(a) === key(b);
}
