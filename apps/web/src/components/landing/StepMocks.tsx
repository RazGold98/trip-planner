import { CalendarIcon, CheckBadgeIcon, MapPinIcon, SparkleIcon } from '../icons/Icons';
import { LogoMark } from '../illustrations/LogoMark';
import './StepMocks.css';

/**
 * Decorative mock-ups for the landing page's "how it works" rows, built from the app's
 * own tokens so they look like the real screens. Sample data only (no real user data);
 * each is aria-hidden by its row, which says the same thing in text.
 */

function Chip({ label, selected = false }: { label: string; selected?: boolean }) {
  return <span className={`mock-chip${selected ? ' is-selected' : ''}`}>{label}</span>;
}

/** Row 1: the trip details form. */
export function TripFormMock() {
  return (
    <div className="mock-card mock-form">
      <div className="mock-form-head">
        <LogoMark size={28} />
        <span className="mock-form-title">טיול חדש</span>
      </div>
      <div className="mock-field">
        <span className="mock-label">יעד</span>
        <span className="mock-input">
          <span className="mock-flag mock-flag-it" />
          Rome, Italy
        </span>
      </div>
      <div className="mock-field">
        <span className="mock-label">מלון</span>
        <span className="mock-input">
          <MapPinIcon size={14} />
          Hotel Example
        </span>
      </div>
      <div className="mock-field">
        <span className="mock-label">תאריכים</span>
        <span className="mock-input">
          <CalendarIcon size={14} />
          12–16 במאי
        </span>
      </div>
      <div className="mock-field">
        <span className="mock-label">תחומי עניין</span>
        <span className="mock-chips">
          <Chip label="מוזיאונים" selected />
          <Chip label="מסעדות" selected />
          <Chip label="טבע" />
        </span>
      </div>
      <div className="mock-field">
        <span className="mock-label">מטרות</span>
        <span className="mock-chips">
          <Chip label="תרבות" selected />
          <Chip label="זוגי" />
        </span>
      </div>
      <div className="mock-field">
        <span className="mock-label">הערות</span>
        <span className="mock-input mock-textarea">אוהבים נוף מגגות</span>
      </div>
      <span className="mock-caption">המחשה בלבד, ללא נתונים אמיתיים</span>
    </div>
  );
}

const MOCK_PLACES = [
  {
    name: 'Sample Museum',
    category: 'מוזיאונים',
    distance: "450 מ'",
    personalized: true,
    dot: 'sights',
  },
  {
    name: 'Example Cafe',
    category: 'בתי קפה',
    distance: "300 מ'",
    personalized: false,
    dot: 'food',
  },
  {
    name: 'Demo Gallery',
    category: 'גלריות',
    distance: "800 מ'",
    personalized: true,
    dot: 'sights',
  },
];

/** Row 2: the attractions bank. */
export function AttractionsMock() {
  return (
    <div className="mock-bank">
      <div className="mock-chips">
        <Chip label="הכול 3" selected />
        <Chip label="מוזיאונים" />
        <Chip label="בתי קפה" />
      </div>
      <div className="mock-places">
        {MOCK_PLACES.map((place) => (
          <div key={place.name} className="mock-card mock-place">
            <div className="mock-place-top">
              <span className="mock-place-name" dir="ltr">
                {place.name}
              </span>
              <span className="mock-badge-verified">
                <CheckBadgeIcon size={12} />
                מאומת
              </span>
            </div>
            {place.personalized && (
              <span className="mock-badge-personal">
                <SparkleIcon size={11} />
                מותאם לטיול שלך
              </span>
            )}
            <span className="mock-place-meta">
              <span className={`mock-dot mock-dot-${place.dot}`} />
              <strong>{place.category}</strong> · {place.distance}
            </span>
          </div>
        ))}
      </div>
      <span className="mock-caption">המחשה בלבד</span>
    </div>
  );
}

const MOCK_DAYS = [
  {
    day: 'יום 1',
    items: [
      ['09:00', 'Sample Museum'],
      ['13:00', 'Example Cafe'],
      ['17:00', 'Demo Park'],
    ],
  },
  {
    day: 'יום 2',
    items: [
      ['10:00', 'Example Market'],
      ['15:00', 'Demo Gallery'],
    ],
  },
];

/** Row 3: a day-by-day schedule (coming soon). */
export function ScheduleMock() {
  return (
    <div className="mock-card mock-schedule">
      <span className="mock-soon">בקרוב</span>
      <div className="mock-days">
        {MOCK_DAYS.map((day) => (
          <div key={day.day} className="mock-day">
            <span className="mock-day-title">{day.day}</span>
            <ol className="mock-timeline">
              {day.items.map(([time, name]) => (
                <li key={time}>
                  <span className="mock-time">{time}</span>
                  <span className="mock-stop" dir="ltr">
                    {name}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      <span className="mock-caption">המחשה בלבד</span>
    </div>
  );
}

/** Row 4: a phone with a chat from the guide bot (coming soon). Generic chat look. */
export function PhoneChatMock() {
  return (
    <div className="mock-phone-wrap">
      <span className="mock-soon mock-soon-floating">בקרוב</span>
      <div className="mock-phone">
        <span className="mock-island" />
        <div className="mock-status">
          <span dir="ltr">9:41</span>
          <span className="mock-status-icons">
            <span className="mock-signal" />
            <span className="mock-battery" />
          </span>
        </div>
        <div className="mock-chat-head">
          <span className="mock-avatar">
            <LogoMark size={30} />
          </span>
          <span className="mock-chat-name">
            יוני מדריך הטיולים
            <small>בוט</small>
          </span>
        </div>
        <div className="mock-chat">
          <div className="mock-bubble">בוקר טוב! הנה התוכנית שלך למחר ברומא:</div>
          <div className="mock-bubble mock-bubble-plan">
            <span>
              <b dir="ltr">09:00</b> · Sample Museum
            </span>
            <span>
              <b dir="ltr">12:30</b> · Example Cafe
            </span>
            <span>
              <b dir="ltr">16:00</b> · Demo Park
            </span>
          </div>
          <div className="mock-quick">
            <span>תודה!</span>
            <span>תראה במפה</span>
          </div>
        </div>
      </div>
    </div>
  );
}
