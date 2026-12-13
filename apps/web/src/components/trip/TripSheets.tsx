import { type ReactNode, useCallback, useMemo, useState } from 'react';
import type { Place } from '../../api/trips';
import { scheduledOf } from '../../utils/day-map';
import { mapsUrl } from '../../utils/places';
import { entryKey, type ScheduleEntry } from '../../utils/schedule';
import type { TripTab } from '../../utils/trip-tabs';
import { focusDayMapEntry } from '../daymap/day-map-store';
import { PlaceDetailsDialog } from '../PlaceDetailsDialog';
import { ActivityActionsSheet } from '../schedule/ActivityActionsSheet';
import { useSchedule } from '../schedule/schedule-context';
import { PositionPicker } from './PositionPicker';
import { type TripSheets, TripSheetsContext } from './trip-sheets';

/** Hosts the phone's shared sheets: a stop's actions and, from there, the place details. */
export function TripSheetsProvider({
  tripId,
  onTab,
  children,
}: {
  tripId: string;
  onTab: (tab: TripTab) => void;
  children: ReactNode;
}) {
  const { items, days } = useSchedule();
  const [actions, setActions] = useState<{ key: string; trigger: HTMLButtonElement } | null>(null);
  const [opened, setOpened] = useState<{ place: Place; item: ScheduleEntry } | null>(null);
  const [picker, setPicker] = useState<{
    key: string;
    dayIndex: number;
    returnTo: Element | null;
  } | null>(null);

  const openActions = useCallback((key: string, trigger: HTMLButtonElement) => {
    focusDayMapEntry(key, 'panel');
    setActions({ key, trigger });
  }, []);
  const openPicker = useCallback(
    (key: string, dayIndex?: number) => {
      const item = items.find((entry) => entryKey(entry) === key);
      if (!item) return;
      setPicker({
        key,
        dayIndex: dayIndex ?? item.dayIndex,
        returnTo: document.activeElement,
      });
    },
    [items],
  );
  const value = useMemo<TripSheets>(() => ({ openActions, openPicker }), [openActions, openPicker]);

  const pickerReturn = picker?.returnTo;
  const closePicker = useCallback(() => {
    setPicker(null);
    requestAnimationFrame(() => {
      if (pickerReturn instanceof HTMLElement && pickerReturn.isConnected) pickerReturn.focus();
    });
  }, [pickerReturn]);

  const actionTrigger = actions?.trigger;
  const closeActions = useCallback(() => {
    const trigger = actionTrigger;
    setActions(null);
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus();
    });
  }, [actionTrigger]);

  return (
    <TripSheetsContext.Provider value={value}>
      {children}

      {actions && (
        <ActivityActionsSheet
          key={actions.key}
          entryKeyValue={actions.key}
          trigger={actions.trigger}
          narrow
          onClose={closeActions}
          onDetails={(place) => {
            const item = items.find((entry) => entryKey(entry) === actions.key);
            // Focus back on the trigger first: the details window returns focus there.
            actions.trigger.focus();
            setActions(null);
            if (item) setOpened({ place, item });
          }}
          onReposition={(key, dayIndex) => {
            setActions(null);
            setPicker({ key, dayIndex, returnTo: actions.trigger });
          }}
          onShowOnMap={(key) => {
            setActions(null);
            onTab('map');
            // Once the map tab is on screen, so its card can scroll into view.
            requestAnimationFrame(() => focusDayMapEntry(key, 'panel'));
          }}
        />
      )}

      {picker && (
        <PositionPicker
          key={`${picker.key}:${picker.dayIndex}`}
          entryKeyValue={picker.key}
          dayIndex={picker.dayIndex}
          onClose={closePicker}
        />
      )}

      {opened && (
        <PlaceDetailsDialog
          tripId={tripId}
          place={opened.place}
          mapUrl={mapsUrl(opened.place)}
          scheduled={scheduledOf(opened.item, days)}
          onClose={() => setOpened(null)}
        />
      )}
    </TripSheetsContext.Provider>
  );
}
