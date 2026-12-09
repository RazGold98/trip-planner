import { useEffect, useState } from 'react';
import type { MapLoadStatus } from '../../utils/day-map.ts';

/**
 * Loads the Google Maps JavaScript API once per page load, with the browser key
 * (never the server key). Everything Google-specific for the day map lives here and in
 * DayMap.tsx, so the map is easy to remove or replace.
 */

/** The few Maps classes the day map uses (no @types/google.maps dependency). */
export type MapsApi = {
  Map: new (element: HTMLElement, options: Record<string, unknown>) => GoogleMap;
  Polyline: new (options: Record<string, unknown>) => MapShape;
  Circle: new (options: Record<string, unknown>) => MapShape;
  OverlayView: new () => OverlayViewBase;
  LatLng: new (lat: number, lng: number) => unknown;
  LatLngBounds: new (
    southWest: { lat: number; lng: number },
    northEast: { lat: number; lng: number },
  ) => unknown;
  preventMapHits: (element: HTMLElement) => void;
};

export type GoogleMap = {
  fitBounds: (bounds: unknown, padding?: number) => void;
  setCenter: (point: { lat: number; lng: number }) => void;
  setZoom: (zoom: number) => void;
  getZoom: () => number | undefined;
  panTo: (point: { lat: number; lng: number }) => void;
};

export type MapShape = { setMap: (map: GoogleMap | null) => void };

export type OverlayViewBase = {
  setMap: (map: GoogleMap | null) => void;
  getPanes: () => { overlayMouseTarget: HTMLElement } | null;
  getProjection: () => {
    fromLatLngToDivPixel: (point: unknown) => { x: number; y: number } | null;
  } | null;
};

/** Puts the script on the page; resolves with the API when it is ready. */
export type ScriptInjector = (url: string) => Promise<MapsApi>;

export const MAPS_CALLBACK = '__tripDayMapReady';
const LOAD_TIMEOUT_MS = 15_000;

export function mapsScriptUrl(apiKey: string): string {
  const params = new URLSearchParams({
    key: apiKey,
    v: 'weekly',
    language: 'iw',
    loading: 'async',
    callback: MAPS_CALLBACK,
  });
  return `https://maps.googleapis.com/maps/api/js?${params.toString()}`;
}

/**
 * One load per page: every caller shares the first attempt, and a failed attempt stays
 * failed until the page reloads (no retry loop against a missing key or a used-up quota).
 */
export function createMapsLoader(inject: ScriptInjector) {
  let pending: Promise<MapsApi> | null = null;
  return (apiKey: string | undefined): Promise<MapsApi> => {
    const key = apiKey?.trim();
    if (!key) return Promise.reject(new Error('NO_MAPS_KEY'));
    pending ??= inject(mapsScriptUrl(key));
    return pending;
  };
}

type MapsWindow = Window & {
  google?: {
    maps?: Record<string, unknown> & { importLibrary?: (name: string) => Promise<unknown> };
  };
  gm_authFailure?: () => void;
  [MAPS_CALLBACK]?: () => void;
};

let authFailed = false;
const authListeners = new Set<() => void>();

/** Google calls window.gm_authFailure for a bad, restricted or unbilled key. */
function watchAuthFailure(win: MapsWindow) {
  const previous = win.gm_authFailure;
  win.gm_authFailure = () => {
    authFailed = true;
    for (const listener of authListeners) listener();
    previous?.();
  };
}

const injectScript: ScriptInjector = (url) =>
  new Promise<MapsApi>((resolve, reject) => {
    const win = window as MapsWindow;
    watchAuthFailure(win);
    const timer = window.setTimeout(() => reject(new Error('MAPS_TIMEOUT')), LOAD_TIMEOUT_MS);
    win[MAPS_CALLBACK] = () => {
      const maps = win.google?.maps;
      const importer = maps?.importLibrary;
      if (!maps || !importer) {
        window.clearTimeout(timer);
        reject(new Error('MAPS_MISSING'));
        return;
      }
      const importLibrary = (name: string) => importer.call(maps, name);
      Promise.all([importLibrary('maps'), importLibrary('core')])
        .then(([mapsLib, coreLib]) => {
          window.clearTimeout(timer);
          const m = mapsLib as Record<string, unknown>;
          const core = coreLib as Record<string, unknown>;
          const OverlayView = m.OverlayView as MapsApi['OverlayView'] & {
            preventMapHitsAndGesturesFrom: (element: HTMLElement) => void;
          };
          resolve({
            Map: m.Map as MapsApi['Map'],
            Polyline: m.Polyline as MapsApi['Polyline'],
            Circle: m.Circle as MapsApi['Circle'],
            OverlayView,
            LatLng: core.LatLng as MapsApi['LatLng'],
            LatLngBounds: core.LatLngBounds as MapsApi['LatLngBounds'],
            preventMapHits: (element) => OverlayView.preventMapHitsAndGesturesFrom(element),
          });
        })
        .catch((error: unknown) => {
          window.clearTimeout(timer);
          reject(error instanceof Error ? error : new Error('MAPS_IMPORT'));
        });
    };
    const script = document.createElement('script');
    script.src = url;
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('MAPS_SCRIPT'));
    };
    document.head.appendChild(script);
  });

export const loadGoogleMaps = createMapsLoader(injectScript);

type LoadState = { status: 'ready'; api: MapsApi } | { status: 'failed' };

/**
 * Loads the API when `enabled` turns true (the card is near the screen).
 * 'failed' also after a key error reported by Google once the map was drawn.
 */
export function useGoogleMaps(
  apiKey: string | undefined,
  enabled: boolean,
): { status: MapLoadStatus; api?: MapsApi } {
  const [state, setState] = useState<LoadState | null>(null);
  const [lostAuth, setLostAuth] = useState(authFailed);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const onAuthFailure = () => setLostAuth(true);
    authListeners.add(onAuthFailure);
    loadGoogleMaps(apiKey).then(
      (api) => {
        if (alive) setState({ status: 'ready', api });
      },
      () => {
        if (alive) setState({ status: 'failed' });
      },
    );
    return () => {
      alive = false;
      authListeners.delete(onAuthFailure);
    };
  }, [apiKey, enabled]);

  if (lostAuth || state?.status === 'failed') return { status: 'failed' };
  if (state?.status === 'ready') return { status: 'ready', api: state.api };
  return { status: enabled ? 'loading' : 'idle' };
}
