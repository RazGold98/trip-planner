import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Place } from '../../api/trips';
import {
  boundsOf,
  type DayMarker,
  dayMarkers,
  isDayMapShown,
  isSinglePoint,
  type LatLng,
  markerCardTarget,
} from '../../utils/day-map';
import { categoryGroup } from '../../utils/day-summary';
import { mapsUrl } from '../../utils/places';
import { BedIcon, ChevronLeftIcon, CompassIcon } from '../icons/Icons';
import { PlaceDetailsDialog } from '../PlaceDetailsDialog';
import { DaySelector } from '../schedule/DaySelector';
import { useSchedule } from '../schedule/schedule-context';
import { MapStops } from '../trip/MapStops';
import { dayCounts } from '../../utils/schedule';
import { focusDayMapEntry, useDayMapArea, useDayMapFocus } from './day-map-store';
import { type GoogleMap, type MapsApi, type OverlayViewBase, useGoogleMaps } from './google-maps';
import './DayMap.css';

/** The browser key (HTTP referrer restricted, Maps JavaScript API only). Never the server key. */
const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY;

const INK = '#0A0A0A';
const SINGLE_POINT_ZOOM = 15;
const FIT_PADDING = 48;

/** Muted, flat map colors; Google's own points of interest and transit are hidden. */
const MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#f3f3f1' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#6b6b68' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#f3f3f1' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ visibility: 'on' }, { color: '#e5e8df' }],
  },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e6e6e2' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#dadad6' }] },
];

/** `group`: the place's category group, the same color as its timeline marker. */
type Pin = LatLng & { key: string; name: string; number?: number; group?: string };

/**
 * "המפה של יום N": the day open in the schedule on a Google map. The hotel, the day's
 * located places numbered in order with a thin line between them, and the bank's radius.
 * Not on the page at all without a browser key or when Google fails.
 */
export function DayMap({
  tripId,
  hotelName,
  variant = 'card',
  onDiscover,
}: {
  tripId: string;
  hotelName: string;
  /**
   * 'tab': the phone's "מפה" tab: the whole screen, day chips on top, stop cards at the
   * bottom; a pin picks its card instead of opening the place window.
   */
  variant?: 'card' | 'tab';
  /** The tab's empty day: go to "גלה". */
  onDiscover?: () => void;
}) {
  const isTab = variant === 'tab';
  const { items, places, activeDay, days } = useSchedule();
  // The place card opened from a pin (the same card, day and time as in the panel).
  const [opened, setOpened] = useState<ReturnType<typeof markerCardTarget<Place>>>(null);
  const openPin = useCallback(
    (key: string) => setOpened(markerCardTarget(key, items, days, places)),
    [items, days, places],
  );
  const area = useDayMapArea(tripId);
  const hotel = area?.hotel ?? null;
  const markers = useMemo(() => dayMarkers(items, activeDay, places), [items, activeDay, places]);
  const [collapsed, setCollapsed] = useState(false);
  // The script loads only once the card is near the screen.
  const [near, setNear] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const { status, api } = useGoogleMaps(MAPS_KEY, near);
  const shown = isDayMapShown({
    apiKey: MAPS_KEY,
    status,
    hasPoints: hotel !== null || markers.length > 0,
  });

  useEffect(() => {
    const card = cardRef.current;
    if (!shown || near || !card) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [shown, near]);

  // A pick belongs to its day.
  useEffect(() => {
    focusDayMapEntry(null);
  }, [activeDay]);

  if (isTab) {
    return (
      <section ref={cardRef} className="day-map is-tab" aria-labelledby={titleId}>
        <h2 id={titleId} className="sr-only">
          המפה של יום {activeDay + 1}
        </h2>
        <div className="day-map-top">
          <DaySelector counts={dayCounts(items, days.length)} listId={bodyId} droppable={false} />
        </div>
        <div
          id={bodyId}
          role="tabpanel"
          aria-labelledby={`${bodyId}-tab-${activeDay}`}
          className="day-map-tab-body"
        >
          <div className="day-map-frame" dir="ltr">
            {shown && status === 'ready' && api ? (
              <MapCanvas
                api={api}
                hotel={hotel}
                hotelName={hotelName}
                markers={markers}
                radiusKm={area?.radiusKm}
                dayIndex={activeDay}
                collapsed={false}
                greedy
                onOpen={() => {}}
              />
            ) : (
              <div className="day-map-placeholder" aria-hidden="true" />
            )}
          </div>
          {!shown && markers.length > 0 && <p className="day-map-off">המפה לא זמינה כרגע</p>}
          {markers.length > 0 ? (
            <MapStops markers={markers} />
          ) : (
            <div className="day-map-empty-card">
              <p>אין עדיין תחנות ביום {activeDay + 1}</p>
              <button type="button" className="btn btn-primary btn-sm" onClick={onDiscover}>
                <CompassIcon size={16} />
                למקומות ב"גלה"
              </button>
            </div>
          )}
        </div>
      </section>
    );
  }

  if (!shown) return null;

  return (
    <section ref={cardRef} className="card day-map" aria-labelledby={titleId}>
      <header className="day-map-header">
        <h2 id={titleId} className="day-map-title">
          המפה של יום {activeDay + 1}
        </h2>
        <button
          type="button"
          className="day-map-toggle"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronLeftIcon size={18} className="day-map-toggle-icon" />
          <span className="sr-only">{collapsed ? 'הצגת המפה' : 'הסתרת המפה'}</span>
        </button>
      </header>

      <div id={bodyId} className="day-map-body" hidden={collapsed}>
        {markers.length === 0 && <p className="day-map-empty">אין עדיין מקומות ביום הזה</p>}
        <div className="day-map-frame" dir="ltr">
          {status === 'ready' && api ? (
            <MapCanvas
              api={api}
              hotel={hotel}
              hotelName={hotelName}
              markers={markers}
              radiusKm={area?.radiusKm}
              dayIndex={activeDay}
              collapsed={collapsed}
              onOpen={openPin}
            />
          ) : (
            <div className="day-map-placeholder" aria-hidden="true" />
          )}
        </div>
      </div>

      {opened && (
        <PlaceDetailsDialog
          tripId={tripId}
          place={opened.place}
          mapUrl={mapsUrl(opened.place)}
          scheduled={opened.scheduled}
          onClose={() => setOpened(null)}
        />
      )}
    </section>
  );
}

function MapCanvas(props: {
  api: MapsApi;
  hotel: LatLng | null;
  hotelName: string;
  markers: DayMarker[];
  radiusKm: number | undefined;
  dayIndex: number;
  collapsed: boolean;
  /** One finger moves the map (the phone's full-screen map). */
  greedy?: boolean;
  onOpen: (key: string) => void;
}) {
  const { api, hotel, hotelName, markers, radiusKm, dayIndex, collapsed, greedy, onOpen } = props;
  const gestureHandling = greedy ? 'greedy' : 'cooperative';
  const [map, setMap] = useState<GoogleMap | null>(null);
  const focus = useDayMapFocus();
  const { places } = useSchedule();
  const firstPoint = hotel ?? markers[0];
  const startRef = useRef(firstPoint);

  // One map per card (each new map is a billed map load).
  const containerRef = useCallback(
    (element: HTMLDivElement | null) => {
      if (!element) return;
      const start = startRef.current;
      setMap(
        new api.Map(element, {
          center: start ? { lat: start.lat, lng: start.lng } : { lat: 0, lng: 0 },
          zoom: 14,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling,
          styles: MAP_STYLES,
        }),
      );
    },
    // gestureHandling is fixed for a map's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api],
  );

  // The line between the day's places, in order (blocks have no marker, so it skips them).
  useEffect(() => {
    if (!map || markers.length < 2) return;
    const line = new api.Polyline({
      map,
      path: markers.map(({ lat, lng }) => ({ lat, lng })),
      clickable: false,
      strokeColor: INK,
      strokeOpacity: 0.7,
      strokeWeight: 2,
    });
    return () => line.setMap(null);
  }, [api, map, markers]);

  // The attractions bank radius around the hotel.
  useEffect(() => {
    if (!map || !hotel || !radiusKm) return;
    const circle = new api.Circle({
      map,
      center: hotel,
      radius: radiusKm * 1000,
      clickable: false,
      strokeColor: INK,
      strokeOpacity: 0.35,
      strokeWeight: 1,
      fillOpacity: 0,
    });
    return () => circle.setMap(null);
  }, [api, map, hotel, radiusKm]);

  // Show the whole day when the day or its places change (and after expanding the card).
  const fitKey = `${dayIndex}|${hotel?.lat},${hotel?.lng}|${markers.map((m) => `${m.key}@${m.lat},${m.lng}`).join(';')}`;
  useEffect(() => {
    if (!map || collapsed) return;
    const bounds = boundsOf([hotel, ...markers]);
    if (!bounds) return;
    if (isSinglePoint(bounds)) {
      map.setCenter({ lat: bounds.north, lng: bounds.east });
      map.setZoom(SINGLE_POINT_ZOOM);
    } else {
      map.fitBounds(
        new api.LatLngBounds(
          { lat: bounds.south, lng: bounds.west },
          { lat: bounds.north, lng: bounds.east },
        ),
        FIT_PADDING,
      );
    }
    // fitKey stands for hotel and markers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, map, collapsed, fitKey]);

  // A place picked in the schedule panel (or on the map): center on it.
  useEffect(() => {
    if (!map || !focus) return;
    const marker = markers.find((m) => m.key === focus.key);
    if (marker) map.panTo({ lat: marker.lat, lng: marker.lng });
    // Only a new pick moves the map, not marker changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focus]);

  const pins = useMemo<Pin[]>(
    () => [
      ...(hotel ? [{ key: 'hotel', name: hotelName, ...hotel }] : []),
      ...markers.map(({ key, placeId, name, number, lat, lng }) => ({
        key,
        name,
        number,
        lat,
        lng,
        group: categoryGroup(places.get(placeId)?.category),
      })),
    ],
    [hotel, hotelName, markers, places],
  );
  const hosts = usePinHosts(api, map, pins);

  return (
    <>
      <div ref={containerRef} className="day-map-canvas" />
      {hosts.map(({ pin, element }) =>
        createPortal(
          <PinButton pin={pin} selected={focus?.key === pin.key} onOpen={onOpen} />,
          element,
          pin.key,
        ),
      )}
    </>
  );
}

function PinButton({
  pin,
  selected,
  onOpen,
}: {
  pin: Pin;
  selected: boolean;
  onOpen: (key: string) => void;
}) {
  if (pin.number === undefined) {
    return (
      <span className="day-map-pin day-map-hotel" role="img" aria-label={`המלון: ${pin.name}`}>
        <BedIcon size={18} />
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className={`day-map-pin day-map-place day-map-place-${pin.group ?? 'other'}${selected ? ' is-selected' : ''}`}
        aria-label={`${pin.number}. ${pin.name}`}
        aria-pressed={selected}
        title={pin.name}
        aria-haspopup="dialog"
        onClick={() => {
          // The row in the panel is highlighted, and the place card opens.
          focusDayMapEntry(pin.key, 'map');
          onOpen(pin.key);
        }}
      >
        {pin.number}
      </button>
      {selected && (
        <span className="day-map-pin-label" dir="auto" aria-hidden="true">
          {pin.name}
        </span>
      )}
    </>
  );
}

/**
 * One map overlay per pin, each with its own element for a React portal (the pins are
 * plain HTML buttons: keyboard and screen reader friendly, styled in CSS).
 */
function usePinHosts(api: MapsApi, map: GoogleMap | null, pins: Pin[]) {
  const hosts = useMemo(
    () => pins.map((pin) => ({ pin, element: document.createElement('div') })),
    [pins],
  );

  useEffect(() => {
    if (!map) return;
    const PinOverlay = pinOverlayClass(api);
    const overlays = hosts.map(({ pin, element }) => {
      const overlay = new PinOverlay(pin, element);
      overlay.setMap(map);
      return overlay;
    });
    return () => {
      for (const overlay of overlays) overlay.setMap(null);
    };
  }, [api, map, hosts]);

  return hosts;
}

type PinOverlayClass = new (point: LatLng, element: HTMLElement) => OverlayViewBase;
const overlayClasses = new WeakMap<MapsApi, PinOverlayClass>();

/** OverlayView exists only after the script loads, so the class is made then (once). */
function pinOverlayClass(api: MapsApi): PinOverlayClass {
  const known = overlayClasses.get(api);
  if (known) return known;

  class PinOverlay extends api.OverlayView {
    private readonly point: LatLng;
    private readonly element: HTMLElement;

    constructor(point: LatLng, element: HTMLElement) {
      super();
      this.point = point;
      this.element = element;
      element.className = 'day-map-pin-host';
    }

    onAdd() {
      api.preventMapHits(this.element);
      this.getPanes()?.overlayMouseTarget.appendChild(this.element);
    }

    draw() {
      const position = this.getProjection()?.fromLatLngToDivPixel(
        new api.LatLng(this.point.lat, this.point.lng),
      );
      if (!position) return;
      this.element.style.left = `${position.x}px`;
      this.element.style.top = `${position.y}px`;
    }

    onRemove() {
      this.element.remove();
    }
  }

  overlayClasses.set(api, PinOverlay);
  return PinOverlay;
}
