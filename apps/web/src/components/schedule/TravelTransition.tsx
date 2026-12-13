/**
 * Extension point, not rendered: the leg between two timeline stops. There is no routing
 * data yet (the day map draws straight lines), so nothing shows travel time or mode, and
 * straight-line distance is never turned into a walking time. A routing provider can fill
 * `TravelLeg` later and the timeline can render this between entries.
 */
export type TravelLeg = {
  mode: 'walk' | 'transit' | 'drive';
  /** From the routing provider, never estimated here. */
  minutes: number;
};

export function TravelTransition({ leg }: { leg: TravelLeg }) {
  return (
    <li className="tl-travel" aria-hidden="true" data-mode={leg.mode}>
      {leg.minutes}
    </li>
  );
}
