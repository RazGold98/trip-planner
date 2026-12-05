import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { TripPlacesMemory } from '../descriptions/trip-places.memory';
import type { Place } from '../places/place.types';
import {
  MAX_BLOCK_TITLE_LENGTH,
  MAX_ITEMS_PER_DAY,
  MAX_NOTE_LENGTH,
  MAX_SCHEDULE_ITEMS,
  type SaveScheduleDto,
  type ScheduleItemDto,
} from './dto/save-schedule.dto';
import { type ScheduleItem, TripSchedule } from './schedule.schema';
import { tripDayCount } from './trip-days';

/** The trip fields the schedule needs. */
export type ScheduleTrip = {
  _id: Types.ObjectId | string;
  startDate: Date;
  endDate: Date;
};

export type ScheduleItemView = ScheduleItem & { place?: Place };

export type ScheduleView = {
  version: number;
  days: number;
  items: ScheduleItemView[];
  /** Place ids without data in the server's memory: the web resolves them. */
  unresolved: string[];
  /** Items on days that are no longer in the trip (removed on the next save). */
  droppedCount: number;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Plain text: control characters (and line breaks) become spaces; spaces collapsed; trimmed. */
function plainText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** A note as plain text, at most 200 characters; '' = none. */
export function cleanNote(note: string | undefined): string | undefined {
  if (note === undefined) return undefined;
  const clean = plainText(note);
  return clean ? Array.from(clean).slice(0, MAX_NOTE_LENGTH).join('') : undefined;
}

/** A custom block title as plain text; '' = none. Not cut: longer than 40 is an error. */
export function cleanTitle(title: string | undefined): string | undefined {
  if (title === undefined) return undefined;
  return plainText(title) || undefined;
}

/** Items saved before blocks existed have no kind: they are places. */
export const isBlock = (item: { kind?: string }): boolean => item.kind === 'block';

/**
 * The trip's day-by-day plan. Stores only place ids, the user's own blocks and choices
 * (day, order, time, note); place data comes from the server's short-lived trip-places memory.
 * No Google request is made here.
 */
@Injectable()
export class ScheduleService {
  constructor(
    @InjectModel(TripSchedule.name) private readonly schedules: Model<TripSchedule>,
    private readonly tripPlaces: TripPlacesMemory,
  ) {}

  async get(trip: ScheduleTrip): Promise<ScheduleView> {
    const doc = await this.schedules
      .findOne({ tripId: new Types.ObjectId(String(trip._id)) })
      .lean()
      .exec();
    return this.view(trip, doc?.version ?? 0, doc?.items ?? []);
  }

  /** The place ids in the trip's stored schedule. */
  async placeIds(tripId: string): Promise<Set<string>> {
    const doc = await this.schedules
      .findOne({ tripId: new Types.ObjectId(tripId) })
      .lean()
      .exec();
    return new Set(
      (doc?.items ?? []).flatMap((item) => (!isBlock(item) && item.placeId ? [item.placeId] : [])),
    );
  }

  /** Replaces the whole list when `dto.version` is the stored one (409 otherwise). */
  async save(trip: ScheduleTrip, ownerId: string, dto: SaveScheduleDto): Promise<ScheduleView> {
    const tripId = new Types.ObjectId(String(trip._id));
    const days = tripDayCount(trip.startDate, trip.endDate);
    const items = this.normalize(dto, days);

    const current = await this.schedules.findOne({ tripId }).lean().exec();
    const currentVersion = current?.version ?? 0;
    if (dto.version !== currentVersion) {
      throw await this.conflict(trip);
    }

    let saved: TripSchedule | null;
    try {
      saved = await this.schedules
        .findOneAndUpdate(
          // Only the version we checked: a save in between makes this match nothing.
          currentVersion === 0 ? { tripId } : { tripId, version: currentVersion },
          {
            $set: { items, ownerId: new Types.ObjectId(ownerId), updatedAt: new Date() },
            $inc: { version: 1 },
          },
          { new: true, upsert: currentVersion === 0, lean: true },
        )
        .exec();
    } catch (err) {
      // Two first saves at once: the second hits the unique tripId.
      if ((err as { code?: number }).code === 11000) throw await this.conflict(trip);
      throw err;
    }
    if (!saved) throw await this.conflict(trip);
    return this.view(trip, saved.version, saved.items);
  }

  async remove(tripId: Types.ObjectId | string): Promise<void> {
    await this.schedules.deleteOne({ tripId: new Types.ObjectId(String(tripId)) }).exec();
  }

  private async conflict(trip: ScheduleTrip): Promise<ConflictException> {
    return new ConflictException({
      statusCode: 409,
      message: 'The schedule was changed elsewhere',
      schedule: await this.get(trip),
    });
  }

  /** Checks the limits and builds the items to store (order 0..n-1 per day). */
  private normalize(dto: SaveScheduleDto, days: number): ScheduleItem[] {
    if (dto.items.length > MAX_SCHEDULE_ITEMS) {
      throw new BadRequestException(`At most ${MAX_SCHEDULE_ITEMS} items per trip`);
    }
    const places = new Set<string>();
    const itemIds = new Set<string>();
    const perDay = new Map<number, number>();

    const built = dto.items.map((input, position) => {
      if (input.dayIndex >= days) {
        throw new BadRequestException(`dayIndex must be between 0 and ${days - 1}`);
      }
      const what = this.kindFields(input);
      if (what.kind === 'place') {
        if (places.has(what.placeId)) {
          throw new BadRequestException('A place can be in the schedule only once');
        }
        places.add(what.placeId);
      }
      const count = (perDay.get(input.dayIndex) ?? 0) + 1;
      if (count > MAX_ITEMS_PER_DAY) {
        throw new BadRequestException(`At most ${MAX_ITEMS_PER_DAY} items per day`);
      }
      perDay.set(input.dayIndex, count);

      // Keep a valid, unused item id; otherwise a new one.
      const itemId =
        input.itemId && UUID.test(input.itemId) && !itemIds.has(input.itemId)
          ? input.itemId
          : randomUUID();
      itemIds.add(itemId);

      const note = cleanNote(input.note);
      return {
        position,
        item: {
          itemId,
          ...what,
          dayIndex: input.dayIndex,
          order: input.order,
          ...(input.time ? { time: input.time } : {}),
          ...(note ? { note } : {}),
        } satisfies ScheduleItem,
      };
    });

    // Order within each day: by the given order, ties by position; then 0..n-1.
    built.sort((a, b) =>
      a.item.dayIndex !== b.item.dayIndex
        ? a.item.dayIndex - b.item.dayIndex
        : a.item.order !== b.item.order
          ? a.item.order - b.item.order
          : a.position - b.position,
    );
    const next = new Map<number, number>();
    return built.map(({ item }) => {
      const order = next.get(item.dayIndex) ?? 0;
      next.set(item.dayIndex, order + 1);
      return { ...item, order };
    });
  }

  /** The kind-specific fields of one item, checked (400 with a clear message). */
  private kindFields(
    input: ScheduleItemDto,
  ):
    | { kind: 'place'; placeId: string }
    | { kind: 'block'; blockType: NonNullable<ScheduleItem['blockType']>; title?: string } {
    if (input.kind === 'block') {
      if (input.placeId !== undefined) {
        throw new BadRequestException('A block cannot have a placeId');
      }
      if (!input.blockType) throw new BadRequestException('blockType is required for a block');
      const title = cleanTitle(input.title);
      if (input.blockType !== 'CUSTOM') {
        if (input.title !== undefined) {
          throw new BadRequestException('title is allowed only for a CUSTOM block');
        }
        return { kind: 'block', blockType: input.blockType };
      }
      if (!title) throw new BadRequestException('title is required for a CUSTOM block');
      if (Array.from(title).length > MAX_BLOCK_TITLE_LENGTH) {
        throw new BadRequestException(`title must be at most ${MAX_BLOCK_TITLE_LENGTH} characters`);
      }
      return { kind: 'block', blockType: 'CUSTOM', title };
    }
    if (!input.placeId) throw new BadRequestException('placeId is required for a place');
    if (input.blockType !== undefined || input.title !== undefined) {
      throw new BadRequestException('blockType and title are allowed only for a block');
    }
    return { kind: 'place', placeId: input.placeId };
  }

  private view(trip: ScheduleTrip, version: number, stored: readonly ScheduleItem[]): ScheduleView {
    const days = tripDayCount(trip.startDate, trip.endDate);
    const tripId = String(trip._id);
    const inRange = stored.filter((item) => item.dayIndex < days);
    const sorted = [...inRange].sort((a, b) => a.dayIndex - b.dayIndex || a.order - b.order);
    const unresolved: string[] = [];
    const items = sorted.map((item): ScheduleItemView => {
      const common = {
        itemId: item.itemId,
        dayIndex: item.dayIndex,
        order: item.order,
        ...(item.time ? { time: item.time } : {}),
        ...(item.note ? { note: item.note } : {}),
      };
      // Blocks are the user's own data: no place, never resolved.
      if (isBlock(item)) {
        return {
          ...common,
          kind: 'block',
          blockType: item.blockType,
          ...(item.blockType === 'CUSTOM' && item.title ? { title: item.title } : {}),
        };
      }
      const placeId = item.placeId ?? '';
      const clean: ScheduleItem = { ...common, kind: 'place', placeId };
      const [place] = this.tripPlaces.find(tripId, [placeId]);
      if (place) return { ...clean, place };
      unresolved.push(placeId);
      return clean;
    });
    return { version, days, items, unresolved, droppedCount: stored.length - inRange.length };
  }
}
