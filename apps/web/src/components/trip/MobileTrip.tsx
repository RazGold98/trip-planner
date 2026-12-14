import { type KeyboardEvent, type ReactNode, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Trip } from '../../api/trips';
import { destinationTitle } from '../../utils/destination-form';
import {
  parseTripView,
  TRIP_TAB_LABELS,
  TRIP_TABS,
  type TripTab,
  tripViewSearch,
} from '../../utils/trip-tabs';
import { AttractionsBank } from '../AttractionsBank';
import { DayMap } from '../daymap/DayMap';
import { DeleteTripButton } from '../DeleteTripButton';
import { HeroPhoto, PhotoCredit } from '../destinations/DestinationPhoto';
import { useDestinationImage } from '../destinations/useDestinationImage';
import {
  ArrowRightIcon,
  CompassIcon,
  ListIcon,
  MapIcon,
  PencilIcon,
  SendIcon,
} from '../icons/Icons';
import { MoreMenu } from '../MoreMenu';
import { SchedulePanel } from '../schedule/SchedulePanel';
import { useSchedule } from '../schedule/schedule-context';
import { TelegramReadyTab } from '../schedule/TelegramReady';
import { TripSheetsProvider } from './TripSheets';
import './MobileTrip.css';

const TAB_ICONS: Record<TripTab, ReactNode> = {
  schedule: <ListIcon size={22} />,
  map: <MapIcon size={22} />,
  discover: <CompassIcon size={22} />,
  yoni: <SendIcon size={22} />,
};

/** "27.12" for a trip date (its UTC calendar day). */
function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${date.getUTCDate()}.${date.getUTCMonth() + 1}`;
}

/**
 * The trip on a phone (≤ 1100px): a compact header and four tabs at the bottom, "לוז"
 * (default), "מפה", "גלה" and "יוני". The tab and the selected day are in the address.
 * Each tab mounts on its first visit and then stays (no second map load, the bank keeps
 * its list); the bank mounts at once, as on desktop, since the schedule waits for it.
 */
export function MobileTrip({ trip, token }: { trip: Trip; token: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { days, activeDay } = useSchedule();
  const { tab } = parseTripView(location.search, days.length);
  const [visited, setVisited] = useState<ReadonlySet<TripTab>>(() => new Set([tab, 'discover']));
  if (!visited.has(tab)) setVisited(new Set([...visited, tab]));

  // The selected day goes into the address (replacing the entry, not adding one).
  useEffect(() => {
    if (days.length === 0) return;
    const next = tripViewSearch(location.search, { day: activeDay });
    if (next !== location.search) {
      navigate({ search: next }, { replace: true, state: location.state });
    }
  }, [activeDay, days.length, location.search, location.state, navigate]);

  function selectTab(next: TripTab) {
    if (next === tab) return;
    navigate({ search: tripViewSearch(location.search, { tab: next }) });
    window.scrollTo({ top: 0 });
  }

  function handleTabKeys(event: KeyboardEvent<HTMLDivElement>) {
    // RTL: the next tab is to the left.
    const step = event.key === 'ArrowLeft' ? 1 : event.key === 'ArrowRight' ? -1 : 0;
    const at = TRIP_TABS.indexOf(tab);
    let next = at + step;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TRIP_TABS.length - 1;
    else if (step === 0) return;
    event.preventDefault();
    const target = TRIP_TABS[(next + TRIP_TABS.length) % TRIP_TABS.length];
    selectTab(target);
    document.getElementById(`mt-tab-${target}`)?.focus();
  }

  return (
    <TripSheetsProvider tripId={trip._id} onTab={selectTab}>
      <div className="mt">
        <TripHeader trip={trip} photoOnly={tab === 'schedule'} />

        {TRIP_TABS.map((name) => (
          <section
            key={name}
            id={`mt-panel-${name}`}
            role="tabpanel"
            aria-labelledby={`mt-tab-${name}`}
            className={`mt-panel mt-panel-${name}`}
            hidden={name !== tab}
          >
            {visited.has(name) && (
              <TabContent tab={name} trip={trip} token={token} onTab={selectTab} />
            )}
          </section>
        ))}

        <nav className="mt-tabbar" aria-label="מסכי הטיול">
          <div className="mt-tabbar-row" role="tablist" onKeyDown={handleTabKeys}>
            {TRIP_TABS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={`mt-tab-${name}`}
                aria-selected={name === tab}
                aria-controls={`mt-panel-${name}`}
                tabIndex={name === tab ? 0 : -1}
                className="mt-tab"
                onClick={() => selectTab(name)}
              >
                {TAB_ICONS[name]}
                <span>{TRIP_TAB_LABELS[name]}</span>
              </button>
            ))}
          </div>
        </nav>
      </div>
    </TripSheetsProvider>
  );
}

function TabContent({
  tab,
  trip,
  token,
  onTab,
}: {
  tab: TripTab;
  trip: Trip;
  token: string;
  onTab: (tab: TripTab) => void;
}) {
  switch (tab) {
    case 'schedule':
      return <SchedulePanel tripId={trip._id} variant="tab" onTab={onTab} />;
    case 'map':
      return (
        <DayMap
          tripId={trip._id}
          hotelName={trip.hotelName}
          variant="tab"
          onDiscover={() => onTab('discover')}
        />
      );
    case 'discover':
      return <AttractionsBank key={trip._id} token={token} tripId={trip._id} variant="tab" />;
    case 'yoni':
      return <TelegramReadyTab tripId={trip._id} />;
  }
}

/**
 * The compact header: photo, back to "הטיולים שלי", title, dates and hotel, and ⋯.
 * `photoOnly` (the "לוז" tab): just the photo; the day header below says the rest, so
 * the title stays for screen readers only.
 */
function TripHeader({ trip, photoOnly }: { trip: Trip; photoOnly: boolean }) {
  const navigate = useNavigate();
  const photo = useDestinationImage(trip);
  const { city, country } = destinationTitle(trip);
  const textHidden = photoOnly && Boolean(photo);

  return (
    <header
      className={`mt-header${photo ? ' has-photo' : ''}${textHidden ? ' is-photo-only' : ''}`}
    >
      {photo && <HeroPhoto image={photo} />}
      <Link to="/" className="mt-header-btn mt-back" aria-label="חזרה לטיולים שלי">
        <ArrowRightIcon size={20} />
      </Link>
      <div className={textHidden ? 'sr-only' : 'mt-header-text'}>
        <h1 className="mt-title">
          {city}
          {country && `, ${country}`}
        </h1>
        <p className="mt-sub">
          <time dateTime={trip.startDate}>{shortDate(trip.startDate)}</time>
          {' – '}
          <time dateTime={trip.endDate}>{shortDate(trip.endDate)}</time>
          {' · '}
          <bdi>{trip.hotelName}</bdi>
        </p>
      </div>
      <MoreMenu className="mt-header-more" label="פעולות לטיול">
        <Link to={`/trips/${trip._id}/edit`} className="btn btn-secondary btn-sm">
          <PencilIcon size={16} />
          ערוך טיול
        </Link>
        <DeleteTripButton tripId={trip._id} onDeleted={() => navigate('/', { replace: true })} />
      </MoreMenu>
      {photo && <PhotoCredit image={photo} />}
    </header>
  );
}
