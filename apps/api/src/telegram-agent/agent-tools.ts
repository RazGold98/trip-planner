import { Injectable, Logger } from '@nestjs/common';
import type { LlmToolCall, LlmToolDefinition } from '../llm/llm.types';
import type { PlaceDetailsResponse } from '../places/place-details.service';
import { MAX_NOTE_LENGTH } from '../schedule/dto/save-schedule.dto';
import { cleanNote } from '../schedule/schedule.service';
import { proposalPreviewText } from '../telegram/telegram-texts';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';
import { dayTitle, tripDayDate } from '../telegram/telegram-dates';
import {
  AgentData,
  type AgentPlace,
  type AgentScheduleItem,
  type AgentTrip,
  GoogleLimitError,
} from './agent-data';
import { PLACE_ID_PATTERN } from './agent-memory';
import { buildMapsUrl } from './maps-link';
import { checkOpeningHours, parseTime, weekdayOf } from './opening-hours';
import { describeChange } from './proposal-describe';
import { type ApplyError, applyChange, type ProposalChange, ProposalStore } from './proposals';
import {
  cleanText,
  MAX_UNTRUSTED_TEXT,
  NO_NAME_TEXT,
  placeName,
  stripInstructions,
} from './place-text';

export { cleanText, placeName } from './place-text';

/**
 * The agent's READ-ONLY tools. The model only picks a tool and its arguments: every
 * argument is checked here (unknown fields refused), and the user and trip always come
 * from the linked chat, never from the model. Ownership is checked on every call.
 */

export const TOOL_NAMES = [
  'get_schedule',
  'get_place_info',
  'check_opening_hours',
  'search_nearby',
  'get_maps_link',
  'propose_add',
  'propose_move',
  'propose_remove',
] as const;

/** The tools that create a proposal (at most one per question). */
export const PROPOSE_TOOLS: ReadonlySet<string> = new Set([
  'propose_add',
  'propose_move',
  'propose_remove',
]);
const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROPOSE_NOTE =
  'Nothing changes yet: the user sees a preview built by the server and must tap approve. Never say the change was made.';
export type ToolName = (typeof TOOL_NAMES)[number];

export const MAX_NEARBY_RESULTS = 5;
export const MAX_QUERY_LENGTH = 80;

/** One tool result sent back to the model, at most (characters of JSON). */
export const MAX_TOOL_RESULT_CHARS = 6000;
const PLACE_ID = PLACE_ID_PATTERN;
/** Which place ids the model may use (the same rule for every place tool). */
const ALLOWED_PLACES =
  'Only for place ids from get_schedule, search_nearby or the remembered places of this conversation.';

export const TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: 'get_schedule',
    description:
      "The user's schedule for the selected trip: time, kind (place or block), place id and name, note. " +
      'Give dayIndex (0 = first day of the trip) for one day; leave it out for the whole trip (compact).',
    parameters: {
      type: 'object',
      properties: { dayIndex: { type: 'integer', minimum: 0, maximum: 99 } },
      additionalProperties: false,
    },
  },
  {
    name: 'get_place_info',
    description:
      'Details of one place: name, category, rating, address, short weekly opening hours. ' +
      ALLOWED_PLACES,
    parameters: {
      type: 'object',
      properties: { placeId: { type: 'string' } },
      required: ['placeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'check_opening_hours',
    description:
      "Whether a place is open on a trip day at a local time (HH:mm, the place's own time), from Google's " +
      'regular hours: open, closed, closes_soon or unknown. Holidays and special days are not known. ' +
      ALLOWED_PLACES,
    parameters: {
      type: 'object',
      properties: {
        placeId: { type: 'string' },
        dayIndex: { type: 'integer', minimum: 0, maximum: 99 },
        time: { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' },
      },
      required: ['placeId', 'dayIndex', 'time'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_nearby',
    description:
      'Verified places (operating now per Google) near the trip hotel, up to 5. Give a short free-text ' +
      'query in English (e.g. "pizza", "pharmacy"), a category, or both.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: MAX_QUERY_LENGTH },
        category: { type: 'string', enum: [...TRIP_INTERESTS] },
        maxResults: { type: 'integer', minimum: 1, maximum: MAX_NEARBY_RESULTS },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_maps_link',
    description:
      'A Google Maps link to one place (for a link, the location, the address, directions or how to get ' +
      'there). Never write a link yourself: use only the url this tool returns. ' +
      ALLOWED_PLACES,
    parameters: {
      type: 'object',
      properties: { placeId: { type: 'string' } },
      required: ['placeId'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_add',
    description:
      'Propose adding a place to a trip day (optionally at a time HH:mm, with a short note). The place must ' +
      'be operating and not already in the schedule. ' +
      ALLOWED_PLACES +
      ' ' +
      PROPOSE_NOTE,
    parameters: {
      type: 'object',
      properties: {
        placeId: { type: 'string' },
        dayIndex: { type: 'integer', minimum: 0, maximum: 99 },
        time: { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' },
        note: { type: 'string', maxLength: MAX_NOTE_LENGTH },
      },
      required: ['placeId', 'dayIndex'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_move',
    description:
      'Propose moving a schedule item (place or block, by its itemId from get_schedule) to a trip day, ' +
      'optionally at a new time (HH:mm; else it keeps its time) or position in the day (0 = first). ' +
      PROPOSE_NOTE,
    parameters: {
      type: 'object',
      properties: {
        itemId: { type: 'string' },
        toDayIndex: { type: 'integer', minimum: 0, maximum: 99 },
        time: { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$' },
        toPosition: { type: 'integer', minimum: 0, maximum: 50 },
      },
      required: ['itemId', 'toDayIndex'],
      additionalProperties: false,
    },
  },
  {
    name: 'propose_remove',
    description:
      'Propose removing a schedule item (by its itemId from get_schedule). ' + PROPOSE_NOTE,
    parameters: {
      type: 'object',
      properties: { itemId: { type: 'string' } },
      required: ['itemId'],
      additionalProperties: false,
    },
  },
];

export type ToolArgs =
  | { name: 'get_schedule'; dayIndex?: number }
  | { name: 'get_place_info'; placeId: string }
  | { name: 'check_opening_hours'; placeId: string; dayIndex: number; time: string }
  | { name: 'search_nearby'; query?: string; category?: TripInterest; maxResults: number }
  | { name: 'get_maps_link'; placeId: string }
  | { name: 'propose_add'; placeId: string; dayIndex: number; time?: string; note?: string }
  | { name: 'propose_move'; itemId: string; toDayIndex: number; time?: string; toPosition?: number }
  | { name: 'propose_remove'; itemId: string };

export type ToolErrorCode =
  | 'unknown_tool'
  | 'invalid_arguments'
  | 'trip_not_available'
  | 'day_out_of_range'
  | 'place_not_allowed'
  | 'place_not_found'
  | 'google_limit_reached'
  | 'not_available'
  | 'too_many_tool_calls'
  | 'tool_failed'
  | 'one_proposal_per_message'
  | 'item_not_found'
  | 'place_already_in_schedule'
  | 'place_not_verified'
  | 'day_full'
  | 'schedule_full'
  | 'nothing_to_change'
  | 'schedule_has_items_outside_trip';

export type ToolResult =
  /**
   * Kept by the agent, never sent to the model: placeData (the data includes Google place
   * content, so the answer names the source), placeIds (remembered in the conversation)
   * and urls (the only links the answer may contain).
   */
  | {
      ok: true;
      data: unknown;
      placeData?: boolean;
      placeIds?: string[];
      urls?: string[];
      /** A proposal was created: the agent stops and the bot sends this code-built preview. */
      proposal?: { proposalId: string; preview: string };
    }
  | { ok: false; error: ToolErrorCode; message: string };

const fail = (error: ToolErrorCode, message: string): ToolResult => ({ ok: false, error, message });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 99;

/** Google text (address, hours): cleaned, instruction-like parts removed; undefined if nothing is left. */
const untrusted = (text: string | undefined) =>
  text === undefined
    ? undefined
    : stripInstructions(cleanText(text, MAX_UNTRUSTED_TEXT)) || undefined;

/**
 * The checked arguments, or why they were refused. The arguments come from the model:
 * JSON text holding an object with only the tool's own fields, each of the right type.
 */
export function parseToolArgs(
  name: string,
  raw: string,
): { ok: true; args: ToolArgs } | { ok: false; result: ToolResult } {
  if (!(TOOL_NAMES as readonly string[]).includes(name)) {
    return {
      ok: false,
      result: fail('unknown_tool', `There is no tool named "${cleanText(name, 40)}".`),
    };
  }
  let value: unknown;
  try {
    value = raw.trim() === '' ? {} : JSON.parse(raw);
  } catch {
    return { ok: false, result: fail('invalid_arguments', 'The arguments are not valid JSON.') };
  }
  if (!isPlainObject(value)) {
    return { ok: false, result: fail('invalid_arguments', 'The arguments must be a JSON object.') };
  }
  const allowed: Record<ToolName, string[]> = {
    get_schedule: ['dayIndex'],
    get_place_info: ['placeId'],
    check_opening_hours: ['placeId', 'dayIndex', 'time'],
    search_nearby: ['query', 'category', 'maxResults'],
    get_maps_link: ['placeId'],
    propose_add: ['placeId', 'dayIndex', 'time', 'note'],
    propose_move: ['itemId', 'toDayIndex', 'time', 'toPosition'],
    propose_remove: ['itemId'],
  };
  const timeOk = (time: unknown) =>
    time === undefined || (typeof time === 'string' && parseTime(time) !== null);
  const itemIdOk = (id: unknown): id is string => typeof id === 'string' && ITEM_ID.test(id);
  const extra = Object.keys(value).filter((key) => !allowed[name as ToolName].includes(key));
  const invalid = (message: string) =>
    ({ ok: false, result: fail('invalid_arguments', message) }) as const;
  if (extra.length > 0) {
    return invalid(`Unknown fields: ${extra.map((key) => cleanText(key, 30)).join(', ')}.`);
  }
  const placeIdOk = (id: unknown): id is string => typeof id === 'string' && PLACE_ID.test(id);

  switch (name as ToolName) {
    case 'get_schedule':
      if (value.dayIndex !== undefined && !isIndex(value.dayIndex)) {
        return invalid('dayIndex must be a whole number from 0.');
      }
      return {
        ok: true,
        args: {
          name: 'get_schedule',
          ...(value.dayIndex !== undefined ? { dayIndex: value.dayIndex as number } : {}),
        },
      };
    case 'propose_add': {
      if (!placeIdOk(value.placeId)) return invalid('placeId must be a place id.');
      if (!isIndex(value.dayIndex)) return invalid('dayIndex must be a whole number from 0.');
      if (!timeOk(value.time)) return invalid('time must be HH:mm (00:00 to 23:59).');
      if (
        value.note !== undefined &&
        (typeof value.note !== 'string' || Array.from(value.note).length > MAX_NOTE_LENGTH)
      ) {
        return invalid(`note must be text of at most ${MAX_NOTE_LENGTH} characters.`);
      }
      const note = typeof value.note === 'string' ? cleanNote(value.note) : undefined;
      return {
        ok: true,
        args: {
          name: 'propose_add',
          placeId: value.placeId,
          dayIndex: value.dayIndex,
          ...(value.time ? { time: value.time as string } : {}),
          ...(note ? { note } : {}),
        },
      };
    }
    case 'propose_move':
      if (!itemIdOk(value.itemId)) return invalid('itemId must be an itemId from get_schedule.');
      if (!isIndex(value.toDayIndex)) return invalid('toDayIndex must be a whole number from 0.');
      if (!timeOk(value.time)) return invalid('time must be HH:mm (00:00 to 23:59).');
      if (
        value.toPosition !== undefined &&
        !(
          Number.isInteger(value.toPosition) &&
          (value.toPosition as number) >= 0 &&
          (value.toPosition as number) <= 50
        )
      ) {
        return invalid('toPosition must be a whole number from 0.');
      }
      return {
        ok: true,
        args: {
          name: 'propose_move',
          itemId: value.itemId.toLowerCase(),
          toDayIndex: value.toDayIndex,
          ...(value.time ? { time: value.time as string } : {}),
          ...(value.toPosition !== undefined ? { toPosition: value.toPosition as number } : {}),
        },
      };
    case 'propose_remove':
      if (!itemIdOk(value.itemId)) return invalid('itemId must be an itemId from get_schedule.');
      return { ok: true, args: { name: 'propose_remove', itemId: value.itemId.toLowerCase() } };
    case 'get_place_info':
    case 'get_maps_link':
      if (!placeIdOk(value.placeId)) return invalid('placeId must be a place id.');
      return { ok: true, args: { name, placeId: value.placeId } as ToolArgs };
    case 'check_opening_hours':
      if (!placeIdOk(value.placeId)) return invalid('placeId must be a place id.');
      if (!isIndex(value.dayIndex)) return invalid('dayIndex must be a whole number from 0.');
      if (typeof value.time !== 'string' || parseTime(value.time) === null) {
        return invalid('time must be HH:mm (00:00 to 23:59).');
      }
      return {
        ok: true,
        args: {
          name: 'check_opening_hours',
          placeId: value.placeId,
          dayIndex: value.dayIndex,
          time: value.time,
        },
      };
    case 'search_nearby': {
      const { query, category, maxResults } = value;
      if (
        query !== undefined &&
        (typeof query !== 'string' ||
          !cleanText(query, MAX_QUERY_LENGTH + 1) ||
          Array.from(query).length > MAX_QUERY_LENGTH)
      ) {
        return invalid(`query must be text of 1 to ${MAX_QUERY_LENGTH} characters.`);
      }
      if (category !== undefined && !(TRIP_INTERESTS as readonly unknown[]).includes(category)) {
        return invalid('category must be one of the listed categories.');
      }
      if (query === undefined && category === undefined)
        return invalid('Give a query or a category.');
      if (
        maxResults !== undefined &&
        !(
          Number.isInteger(maxResults) &&
          (maxResults as number) >= 1 &&
          (maxResults as number) <= MAX_NEARBY_RESULTS
        )
      ) {
        return invalid(`maxResults must be 1 to ${MAX_NEARBY_RESULTS}.`);
      }
      return {
        ok: true,
        args: {
          name: 'search_nearby',
          ...(query !== undefined ? { query: cleanText(query as string, MAX_QUERY_LENGTH) } : {}),
          ...(category !== undefined ? { category: category as TripInterest } : {}),
          maxResults: (maxResults as number | undefined) ?? MAX_NEARBY_RESULTS,
        },
      };
    }
  }
}

/** Per chat: who and which trip (from the link, never from the model) and what was seen. */
export type ToolContext = {
  chatId: number;
  userId: string;
  tripId: string;
  /** Set once a proposal was created in this question (one per question). */
  proposalId?: string;
  /** Preview messages of proposals the new one replaced (the bot removes their buttons). */
  supersededMessageIds?: number[];
  /**
   * Place ids the conversation remembers plus those found in this question (search_nearby
   * and the other tools): the place tools may use them, besides the schedule's places.
   */
  knownIds: Set<string>;
};

/** One executed call, for the agent's log and the eval script. */
export type ToolRun = { name: string; arguments: string; result: ToolResult };

@Injectable()
export class AgentTools {
  private readonly logger = new Logger('AgentTools');

  constructor(
    private readonly data: AgentData,
    private readonly proposals: ProposalStore,
  ) {}

  /**
   * The remembered places for the prompt: their ids, with the names the server already
   * has in memory (no lookup, no Google call).
   */
  rememberedPlaces(
    trip: AgentTrip,
    placeIds: readonly string[],
  ): { placeId: string; name?: string }[] {
    const known = this.data.knownPlaces(trip, placeIds);
    return placeIds.map((placeId) => {
      const place = known.get(placeId);
      return place ? { placeId, name: placeName(place.name) } : { placeId };
    });
  }

  /** Runs one call. Never throws: errors come back as a structured result for the model. */
  async run(call: LlmToolCall, context: ToolContext): Promise<ToolResult> {
    const parsed = parseToolArgs(call.name, call.arguments);
    if (!parsed.ok) return parsed.result;
    if (PROPOSE_TOOLS.has(parsed.args.name) && context.proposalId) {
      return fail(
        'one_proposal_per_message',
        'A proposal was already made for this message. The user must answer it first.',
      );
    }
    try {
      // Ownership on every call: the trip of the linked chat, owned by the linked user.
      const trip = await this.data.trip(context.userId, context.tripId);
      if (!trip) return fail('trip_not_available', 'The selected trip is not available.');
      return await this.execute(parsed.args, trip, context);
    } catch (err) {
      if (err instanceof GoogleLimitError) {
        return fail(
          'google_limit_reached',
          'The daily limit for place data was reached. Try again tomorrow.',
        );
      }
      this.logger.warn(
        `agent tool ${parsed.args.name} failed (${(err as Error)?.name ?? 'Error'})`,
      );
      return fail('tool_failed', 'The tool failed. The data is not available right now.');
    }
  }

  private execute(args: ToolArgs, trip: AgentTrip, context: ToolContext): Promise<ToolResult> {
    switch (args.name) {
      case 'get_schedule':
        return this.getSchedule(trip, args.dayIndex);
      case 'get_place_info':
        return this.getPlaceInfo(trip, args.placeId, context);
      case 'check_opening_hours':
        return this.checkHours(trip, args, context);
      case 'search_nearby':
        return this.searchNearby(trip, args, context);
      case 'get_maps_link':
        return this.getMapsLink(trip, args.placeId, context);
      case 'propose_add':
        return this.proposeAdd(trip, args, context);
      case 'propose_move':
        return this.propose(trip, context, {
          operation: 'move',
          payload: {
            itemId: args.itemId,
            toDayIndex: args.toDayIndex,
            ...(args.time ? { time: args.time } : {}),
            ...(args.toPosition !== undefined ? { toPosition: args.toPosition } : {}),
          },
        });
      case 'propose_remove':
        return this.propose(trip, context, {
          operation: 'remove',
          payload: { itemId: args.itemId },
        });
    }
  }

  private async getSchedule(trip: AgentTrip, dayIndex?: number): Promise<ToolResult> {
    if (dayIndex !== undefined && dayIndex >= trip.dayCount) {
      return fail(
        'day_out_of_range',
        `The trip has ${trip.dayCount} days (dayIndex 0 to ${trip.dayCount - 1}).`,
      );
    }
    const all = await this.data.schedule(trip);
    const items = dayIndex === undefined ? all : all.filter((item) => item.dayIndex === dayIndex);
    const names = await this.data.places(
      trip,
      items.flatMap((item) => (item.kind === 'place' && item.placeId ? [item.placeId] : [])),
    );
    const compact = dayIndex === undefined;
    const days = (dayIndex === undefined ? [...Array(trip.dayCount).keys()] : [dayIndex]).map(
      (day) => ({
        dayIndex: day,
        date: tripDayDate(trip, day),
        title: dayTitle(tripDayDate(trip, day)),
        items: items
          .filter((item) => item.dayIndex === day)
          .sort((a, b) => a.order - b.order)
          .map((item) => scheduleEntry(item, names, compact)),
      }),
    );
    return {
      ok: true,
      data: { dayCount: trip.dayCount, days },
      placeData: names.size > 0,
      placeIds: items.flatMap((item) =>
        item.kind === 'place' && item.placeId ? [item.placeId] : [],
      ),
    };
  }

  /**
   * Allowed: the trip's schedule places, the places the user added to the bank, and the
   * places this conversation knows. `trip` is read for this call (ownership checked).
   */
  private async allowed(trip: AgentTrip, placeId: string, context: ToolContext): Promise<boolean> {
    if (context.knownIds.has(placeId)) return true;
    if (trip.customPlaceIds?.includes(placeId)) return true;
    const items = await this.data.schedule(trip);
    return items.some((item) => item.kind === 'place' && item.placeId === placeId);
  }

  private async getPlaceInfo(
    trip: AgentTrip,
    placeId: string,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (!(await this.allowed(trip, placeId, context))) {
      return fail(
        'place_not_allowed',
        'Only places from the schedule, search_nearby or the remembered places can be looked up.',
      );
    }
    const place = (await this.data.places(trip, [placeId])).get(placeId);
    const details = await this.data.details(placeId);
    if (!place && !details.available) return detailsFailure(details);
    return {
      ok: true,
      placeData: true,
      placeIds: [placeId],
      data: {
        placeId,
        ...(place ? placeFields(place) : {}),
        ...(details.available
          ? {
              ...(details.rating !== undefined ? { rating: details.rating } : {}),
              ...(details.ratingCount !== undefined ? { ratingCount: details.ratingCount } : {}),
              ...(details.weekdayDescriptions
                ? {
                    weeklyHours: details.weekdayDescriptions.flatMap(
                      (line) => untrusted(line) ?? [],
                    ),
                  }
                : { weeklyHours: 'unknown' }),
            }
          : { details: detailsFailure(details) }),
      },
    };
  }

  private async checkHours(
    trip: AgentTrip,
    args: Extract<ToolArgs, { name: 'check_opening_hours' }>,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (args.dayIndex >= trip.dayCount) {
      return fail(
        'day_out_of_range',
        `The trip has ${trip.dayCount} days (dayIndex 0 to ${trip.dayCount - 1}).`,
      );
    }
    if (!(await this.allowed(trip, args.placeId, context))) {
      return fail(
        'place_not_allowed',
        'Only places from the schedule, search_nearby or the remembered places can be checked.',
      );
    }
    const details = await this.data.details(args.placeId);
    if (!details.available) return detailsFailure(details);
    const date = tripDayDate(trip, args.dayIndex);
    const check = checkOpeningHours(details.periods, weekdayOf(date), args.time);
    const place = (await this.data.places(trip, [args.placeId])).get(args.placeId);
    return {
      ok: true,
      placeData: true,
      placeIds: [args.placeId],
      data: {
        placeId: args.placeId,
        ...(place ? { name: placeName(place.name) } : {}),
        dayIndex: args.dayIndex,
        day: dayTitle(date),
        time: args.time,
        ...check,
        basis: 'regular opening hours from Google (holidays and special days are not known)',
      },
    };
  }

  private async searchNearby(
    trip: AgentTrip,
    args: Extract<ToolArgs, { name: 'search_nearby' }>,
    context: ToolContext,
  ): Promise<ToolResult> {
    const places = await this.data.nearby(trip, {
      query: args.query,
      category: args.category,
      maxResults: args.maxResults,
    });
    for (const place of places) context.knownIds.add(place.id);
    return {
      ok: true,
      placeData: places.length > 0,
      placeIds: places.map((place) => place.id),
      data: { places: places.map((place) => ({ placeId: place.id, ...placeFields(place) })) },
    };
  }

  /** A Maps link built in code (no Google request): the name from what the server already knows. */
  private async getMapsLink(
    trip: AgentTrip,
    placeId: string,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (!(await this.allowed(trip, placeId, context))) {
      return fail(
        'place_not_allowed',
        'Only places from the schedule, search_nearby or the remembered places can be linked.',
      );
    }
    // Memory and the short lookup cache, like get_place_info for a known place.
    const place = (await this.data.places(trip, [placeId])).get(placeId);
    const name = place ? placeName(place.name) : undefined;
    const url = buildMapsUrl({ placeId, name: name === NO_NAME_TEXT ? undefined : name });
    return {
      ok: true,
      placeData: true,
      placeIds: [placeId],
      urls: [url],
      data: name
        ? { url, name }
        : {
            url,
            name: null,
            note: 'The place name is not available right now; the link opens the place by its id.',
          },
    };
  }

  /** propose_add: the place must be allowed, verified and not in the schedule yet. */
  private async proposeAdd(
    trip: AgentTrip,
    args: Extract<ToolArgs, { name: 'propose_add' }>,
    context: ToolContext,
  ): Promise<ToolResult> {
    if (args.dayIndex >= trip.dayCount) return dayOutOfRange(trip);
    if (!(await this.allowed(trip, args.placeId, context))) {
      return fail(
        'place_not_allowed',
        'Only places from the schedule, search_nearby or the remembered places can be added.',
      );
    }
    // The verification rule (OPERATIONAL): the server knows the place only when it passed.
    if (!(await this.data.places(trip, [args.placeId])).has(args.placeId)) {
      return fail(
        'place_not_verified',
        'This place could not be confirmed as operating right now, so it cannot be added.',
      );
    }
    return this.propose(trip, context, {
      operation: 'add',
      payload: {
        placeId: args.placeId,
        dayIndex: args.dayIndex,
        ...(args.time ? { time: args.time } : {}),
        ...(args.note ? { note: args.note } : {}),
      },
    });
  }

  /**
   * Checks the change against the CURRENT schedule (without saving anything), stores the
   * proposal and builds its preview in code.
   */
  /**
   * Whether the place is closed at the new day and time (Google's regular hours). Only for
   * an added place with a time, or a moved place whose day or time changes. One details
   * lookup at most (the details service answers from its cache first). Any failure or
   * missing hours: no warning, never a refusal.
   */
  private async closedAt(
    trip: AgentTrip,
    change: ProposalChange,
    items: readonly AgentScheduleItem[],
  ): Promise<boolean> {
    let target: { placeId: string; dayIndex: number; time: string } | undefined;
    if (change.operation === 'add' && change.payload.time) {
      const { placeId, dayIndex, time } = change.payload;
      target = { placeId, dayIndex, time };
    } else if (change.operation === 'move') {
      const item = items.find((i) => i.itemId === change.payload.itemId);
      const time = change.payload.time ?? item?.time;
      const changed = item && (change.payload.toDayIndex !== item.dayIndex || time !== item.time);
      if (item?.kind === 'place' && item.placeId && time && changed) {
        target = { placeId: item.placeId, dayIndex: change.payload.toDayIndex, time };
      }
    }
    if (!target) return false;
    try {
      const details = await this.data.details(target.placeId);
      if (!details.available) return false;
      const weekday = weekdayOf(tripDayDate(trip, target.dayIndex));
      return checkOpeningHours(details.periods, weekday, target.time).status === 'closed';
    } catch (err) {
      this.logger.warn(`agent closed-hours check skipped (${(err as Error)?.name ?? 'Error'})`);
      return false;
    }
  }

  private async propose(
    trip: AgentTrip,
    context: ToolContext,
    change: ProposalChange,
  ): Promise<ToolResult> {
    const { version, items, outsideTrip } = await this.data.snapshot(trip);
    // A save replaces the whole list and would drop those items: refuse instead.
    if (outsideTrip > 0) {
      return fail(
        'schedule_has_items_outside_trip',
        `The schedule has ${outsideTrip} item(s) on days after the trip's last day (the trip dates ` +
          'were changed). Nothing can be changed here until they are moved or removed on the website.',
      );
    }
    const dry = applyChange(items, change, trip.dayCount);
    if (!dry.ok) return applyFailure(dry.error, trip);
    const described = await describeChange(this.data, trip, change, items);
    if (!described) return applyFailure('item_not_found', trip);

    const closedWarning = await this.closedAt(trip, change, items);
    // The previous pending proposal of the chat is replaced: its buttons go.
    const superseded = await this.proposals.cancelPending(context.chatId);
    context.supersededMessageIds = [
      ...(context.supersededMessageIds ?? []),
      ...superseded.flatMap((p) => (p.messageId !== undefined ? [p.messageId] : [])),
    ];
    const proposal = await this.proposals.create({
      ...change,
      chatId: context.chatId,
      userId: context.userId,
      tripId: trip.id,
      baseScheduleVersion: version,
    });
    context.proposalId = proposal.proposalId;
    const preview = proposalPreviewText(described.description, {
      note: change.operation === 'add' ? change.payload.note : undefined,
      closedWarning,
      googleSource: described.placeData,
    });
    const placeId =
      change.operation === 'add'
        ? change.payload.placeId
        : items.find((item) => item.itemId === change.payload.itemId)?.placeId;
    return {
      ok: true,
      placeData: described.placeData,
      placeIds: placeId ? [placeId] : [],
      proposal: { proposalId: proposal.proposalId, preview },
      data: {
        status: 'waiting_for_user_approval',
        note: 'The user now sees the preview with approve and cancel buttons. Nothing changed yet.',
      },
    };
  }
}

function placeFields(place: AgentPlace): Record<string, unknown> {
  return {
    name: placeName(place.name),
    ...(place.category ? { category: place.category } : {}),
    ...(place.address ? { address: untrusted(place.address) } : {}),
    ...(place.distanceMeters !== undefined
      ? { distanceFromHotelMeters: place.distanceMeters }
      : {}),
    ...(place.rating !== undefined ? { rating: place.rating } : {}),
  };
}

function scheduleEntry(
  item: AgentScheduleItem,
  names: ReadonlyMap<string, AgentPlace>,
  compact: boolean,
): Record<string, unknown> {
  const note = item.note ? cleanText(item.note, compact ? 80 : 200) : undefined;
  const common = { ...(item.time ? { time: item.time } : {}), ...(note ? { note } : {}) };
  const id = { itemId: item.itemId, order: item.order };
  if (item.kind === 'block') {
    return {
      ...id,
      kind: 'block',
      blockType: item.blockType,
      ...(item.title ? { title: cleanText(item.title, 40) } : {}),
      ...common,
    };
  }
  const place = item.placeId ? names.get(item.placeId) : undefined;
  return {
    ...id,
    kind: 'place',
    placeId: item.placeId,
    name: place ? placeName(place.name) : 'unknown (name not available right now)',
    ...(place?.category && !compact ? { category: place.category } : {}),
    ...common,
  };
}

function detailsFailure(details: Exclude<PlaceDetailsResponse, { available: true }>): ToolResult {
  return details.reason === 'DAILY_LIMIT'
    ? fail(
        'google_limit_reached',
        'The daily limit for place details was reached. Try again tomorrow.',
      )
    : fail('not_available', 'No details are available for this place right now.');
}

/** The result as tool-message text for the model (cut when very long). */
export function toolResultText(result: ToolResult): string {
  // Only ok and data (or the error) go to the model; placeData, placeIds and urls stay here.
  const text = JSON.stringify(result.ok ? { ok: true, data: result.data } : result);
  if (text.length <= MAX_TOOL_RESULT_CHARS) return text;
  return JSON.stringify(fail('tool_failed', 'The result was too long. Ask for one day only.'));
}

function dayOutOfRange(trip: AgentTrip): ToolResult {
  return fail(
    'day_out_of_range',
    `The trip has ${trip.dayCount} days (dayIndex 0 to ${trip.dayCount - 1}).`,
  );
}

function applyFailure(error: ApplyError, trip: AgentTrip): ToolResult {
  const messages: Record<ApplyError, string> = {
    item_not_found: 'There is no item with this itemId in the current schedule. Call get_schedule.',
    place_already_in_schedule:
      'This place is already in the schedule (a place can be there only once). Use propose_move to move it.',
    day_full: 'That day already has the maximum number of items.',
    schedule_full: 'The schedule already has the maximum number of items.',
    day_out_of_range: `The trip has ${trip.dayCount} days (dayIndex 0 to ${trip.dayCount - 1}).`,
    nothing_to_change: 'This would not change anything.',
  };
  return fail(error, messages[error]);
}
