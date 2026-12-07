import { Injectable, Logger } from '@nestjs/common';
import type { LlmToolCall, LlmToolDefinition } from '../llm/llm.types';
import type { PlaceDetailsResponse } from '../places/place-details.service';
import { TRIP_INTERESTS, type TripInterest } from '../trips/trip-options';
import { dayTitle, tripDayDate } from '../telegram/telegram-dates';
import {
  AgentData,
  type AgentPlace,
  type AgentScheduleItem,
  type AgentTrip,
  GoogleLimitError,
} from './agent-data';
import { checkOpeningHours, parseTime, weekdayOf } from './opening-hours';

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
] as const;
export type ToolName = (typeof TOOL_NAMES)[number];

export const MAX_NEARBY_RESULTS = 5;
export const MAX_QUERY_LENGTH = 80;
/** Text from Google (names, addresses, hours) is cut to this length. */
const MAX_UNTRUSTED_TEXT = 120;
/** One tool result sent back to the model, at most (characters of JSON). */
export const MAX_TOOL_RESULT_CHARS = 6000;
const PLACE_ID = /^[A-Za-z0-9_-]{1,300}$/;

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
      'Details of one place: name, category, rating, address, short weekly opening hours. Only for place ids ' +
      'from get_schedule or search_nearby in this conversation.',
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
      'regular hours: open, closed, closes_soon or unknown. Holidays and special days are not known.',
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
];

export type ToolArgs =
  | { name: 'get_schedule'; dayIndex?: number }
  | { name: 'get_place_info'; placeId: string }
  | { name: 'check_opening_hours'; placeId: string; dayIndex: number; time: string }
  | { name: 'search_nearby'; query?: string; category?: TripInterest; maxResults: number };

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
  | 'tool_failed';

export type ToolResult =
  /** placeData: the data includes Google place content (the answer names the source). */
  | { ok: true; data: unknown; placeData?: boolean }
  | { ok: false; error: ToolErrorCode; message: string };

const fail = (error: ToolErrorCode, message: string): ToolResult => ({ ok: false, error, message });

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 99;

/** Removes control and direction characters, folds whitespace and cuts the length. */
export function cleanText(text: string, max: number): string {
  const clean = text
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(clean);
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : clean;
}

const untrusted = (text: string | undefined) =>
  text === undefined ? undefined : cleanText(text, MAX_UNTRUSTED_TEXT);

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
  };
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
    case 'get_place_info':
      if (!placeIdOk(value.placeId)) return invalid('placeId must be a place id.');
      return { ok: true, args: { name: 'get_place_info', placeId: value.placeId } };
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
  userId: string;
  tripId: string;
  /** Place ids from search_nearby in this conversation (get_place_info may use them). */
  nearbyIds: Set<string>;
};

/** One executed call, for the agent's log and the eval script. */
export type ToolRun = { name: string; arguments: string; result: ToolResult };

@Injectable()
export class AgentTools {
  private readonly logger = new Logger('AgentTools');

  constructor(private readonly data: AgentData) {}

  /** Runs one call. Never throws: errors come back as a structured result for the model. */
  async run(call: LlmToolCall, context: ToolContext): Promise<ToolResult> {
    const parsed = parseToolArgs(call.name, call.arguments);
    if (!parsed.ok) return parsed.result;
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
    return { ok: true, data: { dayCount: trip.dayCount, days }, placeData: names.size > 0 };
  }

  /** Allowed: the trip's schedule places and this conversation's nearby results. */
  private async allowed(trip: AgentTrip, placeId: string, context: ToolContext): Promise<boolean> {
    if (context.nearbyIds.has(placeId)) return true;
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
        'Only places from the schedule or from search_nearby can be looked up.',
      );
    }
    const place = (await this.data.places(trip, [placeId])).get(placeId);
    const details = await this.data.details(placeId);
    if (!place && !details.available) return detailsFailure(details);
    return {
      ok: true,
      placeData: true,
      data: {
        placeId,
        ...(place ? placeFields(place) : {}),
        ...(details.available
          ? {
              ...(details.rating !== undefined ? { rating: details.rating } : {}),
              ...(details.ratingCount !== undefined ? { ratingCount: details.ratingCount } : {}),
              ...(details.weekdayDescriptions
                ? { weeklyHours: details.weekdayDescriptions.map((line) => untrusted(line)) }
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
        'Only places from the schedule or from search_nearby can be checked.',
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
      data: {
        placeId: args.placeId,
        ...(place ? { name: untrusted(place.name) } : {}),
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
    for (const place of places) context.nearbyIds.add(place.id);
    return {
      ok: true,
      placeData: places.length > 0,
      data: { places: places.map((place) => ({ placeId: place.id, ...placeFields(place) })) },
    };
  }
}

function placeFields(place: AgentPlace): Record<string, unknown> {
  return {
    name: untrusted(place.name),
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
  if (item.kind === 'block') {
    return {
      kind: 'block',
      blockType: item.blockType,
      ...(item.title ? { title: cleanText(item.title, 40) } : {}),
      ...common,
    };
  }
  const place = item.placeId ? names.get(item.placeId) : undefined;
  return {
    kind: 'place',
    placeId: item.placeId,
    name: place ? untrusted(place.name) : 'unknown (name not available right now)',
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
  const text = JSON.stringify(result.ok ? { ok: true, data: result.data } : result);
  if (text.length <= MAX_TOOL_RESULT_CHARS) return text;
  return JSON.stringify(fail('tool_failed', 'The result was too long. Ask for one day only.'));
}
