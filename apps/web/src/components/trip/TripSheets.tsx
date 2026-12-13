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

  const openActions = useCallback((key: string, trigger: HTMLButtonElement) => {
    focusDayMapEntry(key, 'panel');
    setActions({ key, trigger });
  }, []);
  const value = useMemo<TripSheets>(() => ({ openActions }), [openActions]);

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
          onShowOnMap={(key) => {
            setActions(null);
            focusDayMapEntry(key, 'panel');
            onTab('map');
          }}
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
