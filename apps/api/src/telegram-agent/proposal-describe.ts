import { blockText, type BlockKind, UNKNOWN_PLACE_NAME } from '../telegram/telegram-format';
import { dayTitle, tripDayDate } from '../telegram/telegram-dates';
import type { ChangeDescription } from '../telegram/telegram-texts';
import type { AgentData, AgentScheduleItem, AgentTrip } from './agent-data';
import { placeName } from './place-text';
import type { ProposalChange } from './proposals';

/** "יום חמישי 10.12" */
export const dayLabel = (trip: AgentTrip, dayIndex: number) =>
  dayTitle(tripDayDate(trip, dayIndex));

/**
 * The change in words, built only by code: the day from the trip dates, the place name
 * from the server's place data (cleaned like any Google text), a block's label from its
 * type. Nothing here comes from the model. `placeData`: a Google place name is in it.
 */
export async function describeChange(
  data: AgentData,
  trip: AgentTrip,
  change: ProposalChange,
  items: readonly AgentScheduleItem[],
): Promise<{ description: ChangeDescription; placeData: boolean } | null> {
  const nameOf = async (
    item: Pick<AgentScheduleItem, 'kind' | 'placeId' | 'blockType' | 'title'>,
  ) => {
    if (item.kind === 'block') {
      return {
        name: blockText({
          kind: 'block',
          blockType: (item.blockType ?? 'CUSTOM') as BlockKind,
          title: item.title,
        }),
        placeData: false,
      };
    }
    const place = item.placeId
      ? (await data.places(trip, [item.placeId])).get(item.placeId)
      : undefined;
    const name = place ? placeName(place.name) : UNKNOWN_PLACE_NAME;
    return { name, placeData: !!place };
  };

  if (change.operation === 'add') {
    const { name, placeData } = await nameOf({ kind: 'place', placeId: change.payload.placeId });
    return {
      placeData,
      description: {
        operation: 'add',
        name,
        day: dayLabel(trip, change.payload.dayIndex),
        ...(change.payload.time ? { time: change.payload.time } : {}),
      },
    };
  }
  const item = items.find((i) => i.itemId === change.payload.itemId);
  if (!item) return null;
  const { name, placeData } = await nameOf(item);
  if (change.operation === 'remove') {
    return {
      placeData,
      description: {
        operation: 'remove',
        name,
        day: dayLabel(trip, item.dayIndex),
        ...(item.time ? { time: item.time } : {}),
      },
    };
  }
  const toTime = change.payload.time ?? item.time;
  return {
    placeData,
    description: {
      operation: 'move',
      name,
      fromDay: dayLabel(trip, item.dayIndex),
      ...(item.time ? { fromTime: item.time } : {}),
      toDay: dayLabel(trip, change.payload.toDayIndex),
      ...(toTime ? { toTime } : {}),
    },
  };
}
