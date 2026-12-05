/**
 * Decorative mock-ups for the landing story blocks: sample data only (no real user or
 * Google data). Each is aria-hidden by its block, whose text says the same thing.
 */

function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="m5 12.5 4.5 4.5L19 7.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A floating translucent label with a check mark. */
function GlassChip({ label, className = '' }: { label: string; className?: string }) {
  return (
    <span className={`lp-glass ${className}`}>
      <Check />
      {label}
    </span>
  );
}

function Field({ label, value, ltr = false }: { label: string; value: string; ltr?: boolean }) {
  return (
    <div className="lp-mock-field">
      <span className="lp-mock-label">{label}</span>
      <span className="lp-mock-input" dir={ltr ? 'ltr' : undefined}>
        {value}
      </span>
    </div>
  );
}

/** 1: the trip details form. */
export function DetailsMock() {
  return (
    <div className="lp-visual">
      <div className="lp-mock-card lp-mock-form">
        <span className="lp-mock-title">טיול חדש</span>
        <Field label="יעד" value="Rome, Italy" ltr />
        <Field label="מלון" value="Hotel Example" ltr />
        <Field label="תאריכים" value="12–16 במאי" />
        <div className="lp-mock-field">
          <span className="lp-mock-label">תחומי עניין</span>
          <span className="lp-mock-chips">
            <span className="lp-mock-chip is-on">מוזיאונים</span>
            <span className="lp-mock-chip is-on">מסעדות</span>
            <span className="lp-mock-chip">טבע</span>
          </span>
        </div>
        <Field label="הערות" value="אוהבים נוף מגגות" />
      </div>
      <GlassChip label="המלון נבחר" className="lp-glass-a" />
      <GlassChip label="2 תחומי עניין" className="lp-glass-b" />
    </div>
  );
}

const PLACES = [
  { name: 'Sample Museum', meta: 'מוזיאונים · 450 מ׳', personal: true },
  { name: 'Example Cafe', meta: 'בתי קפה · 300 מ׳', personal: false },
  { name: 'Demo Gallery', meta: 'גלריות · 800 מ׳', personal: true },
];

/** 2: attraction cards with the badges. */
export function BankMock() {
  return (
    <div className="lp-visual">
      <div className="lp-mock-stack">
        {PLACES.map((place) => (
          <div key={place.name} className="lp-mock-card lp-mock-place">
            <div className="lp-mock-place-top">
              <span className="lp-mock-place-name" dir="ltr">
                {place.name}
              </span>
              <span className="lp-mock-badge">
                <Check />
                מאומת
              </span>
            </div>
            <span className="lp-mock-meta">{place.meta}</span>
            {place.personal && <span className="lp-mock-badge-soft">מותאם לטיול שלך</span>}
          </div>
        ))}
      </div>
      <GlassChip label="מ-Google Maps" className="lp-glass-a" />
    </div>
  );
}

const DAY = [
  ['09:00', 'Sample Museum'],
  ['13:00', 'Example Cafe'],
  ['15:30', 'מנוחה במלון'],
  ['18:00', 'Demo Park'],
];

/** 3: the day-by-day schedule. */
export function ScheduleMock() {
  return (
    <div className="lp-visual">
      <div className="lp-mock-card lp-mock-schedule">
        <div className="lp-mock-days">
          <span className="lp-mock-day is-on">יום א׳ 12.5</span>
          <span className="lp-mock-day">יום ב׳ 13.5</span>
          <span className="lp-mock-day">יום ג׳ 14.5</span>
        </div>
        <ol className="lp-mock-rows">
          {DAY.map(([time, name]) => (
            <li key={time} className="lp-mock-row">
              <span className="lp-mock-grip" />
              <span className="lp-mock-row-name" dir="auto">
                {name}
              </span>
              <span className="lp-mock-time" dir="ltr">
                {time}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <GlassChip label="נשמר" className="lp-glass-b" />
    </div>
  );
}

/** 4: a phone with a chat from the guide bot (generic chat look, no app logo). */
export function PhoneMock() {
  return (
    <div className="lp-visual">
      <div className="lp-phone">
        <span className="lp-phone-island" />
        <div className="lp-phone-head">
          <span className="lp-phone-avatar">י</span>
          <span className="lp-phone-name">
            יוני מדריך הטיולים
            <small>בוט</small>
          </span>
        </div>
        <div className="lp-phone-chat">
          <div className="lp-bubble">בוקר טוב! זו התוכנית שלך להיום ברומא:</div>
          <div className="lp-bubble lp-bubble-plan">
            <span>
              <b dir="ltr">09:00</b> · Sample Museum
            </span>
            <span>
              <b dir="ltr">13:00</b> · Example Cafe
            </span>
            <span>
              <b dir="ltr">18:00</b> · Demo Park
            </span>
          </div>
          <div className="lp-bubble lp-bubble-me">איפה כדאי לאכול בערב?</div>
        </div>
      </div>
    </div>
  );
}
