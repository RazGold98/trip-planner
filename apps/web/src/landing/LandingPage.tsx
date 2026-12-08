import '@fontsource/heebo/hebrew-800.css';
import '@fontsource/heebo/latin-800.css';
import '@fontsource/heebo/hebrew-900.css';
import '@fontsource/heebo/latin-900.css';
import '@fontsource/inter/latin-800.css';
import { type MouseEvent, type ReactNode, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { CheckBadgeIcon, HeartIcon, MapPinIcon, PencilIcon } from '../components/icons/Icons';
import { AuthModal } from './AuthModal';
import { type AuthMode, initialAuthModal, redirectTarget } from './auth-route';
import { HERO_CREDIT, isCreditShown } from './hero-credit';
import { Reveal } from './Reveal';
import { BankMock, DetailsMock, PhoneMock, ScheduleMock } from './StoryMocks';
import './LandingPage.css';

/** Scrolls to a section (instantly with reduced motion). */
function scrollToId(event: MouseEvent, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  history.replaceState(null, '', `#${id}`);
}

type Story = {
  tone: 'blue' | 'rust' | 'olive' | 'charcoal';
  step: string;
  soon?: boolean;
  title: string;
  text: string;
  visual: ReactNode;
};

const STORIES: Story[] = [
  {
    tone: 'blue',
    step: '1 · הזנת פרטים',
    title: 'מספרים לנו מה אתם אוהבים.',
    text: 'יעד, מלון, תאריכים, תחומי עניין והערות חופשיות. זה כל מה שצריך להתחיל.',
    visual: <DetailsMock />,
  },
  {
    tone: 'rust',
    step: '2 · בנק אטרקציות',
    title: 'מקומות אמיתיים. סביב המלון.',
    text: 'החיפוש מותאם לטיול שלכם, והמקומות באים מ-Google Maps ומסומנים כמאומתים.',
    visual: <BankMock />,
  },
  {
    tone: 'olive',
    step: '3 · לוח זמנים',
    title: 'גוררים. והלוז מוכן.',
    text: 'בוחרים אטרקציות מהבנק ומסדרים אותן יום אחרי יום, עם שעות והערות.',
    visual: <ScheduleMock />,
  },
  {
    tone: 'charcoal',
    step: '4 · הבוט בטלגרם',
    soon: true,
    title: 'הטיול נשלח אליכם לטלפון.',
    text: 'בקרוב, הלוז יגיע לבוט ״יוני מדריך הטיולים״ בטלגרם, ותוכלו לשאול אותו על הדרך.',
    visual: <PhoneMock />,
  },
];

const REASONS = [
  {
    icon: <MapPinIcon size={28} strokeWidth={1.25} />,
    title: 'מקומות אמיתיים',
    text: 'המקומות מגיעים מ-Google Maps, ולא הומצאו על ידי בינה מלאכותית.',
  },
  {
    icon: <HeartIcon size={28} strokeWidth={1.25} />,
    title: 'מותאם לטיול שלכם',
    text: 'התוצאות נבחרות לפי היעד, המלון, תחומי העניין וההערות שלכם.',
  },
  {
    icon: <CheckBadgeIcon size={28} strokeWidth={1.25} />,
    title: 'סימון ברור',
    text: 'מקומות מאומתים מסומנים, ומקומות סגורים או לא זמינים לא מוצגים.',
  },
  {
    icon: <PencilIcon size={28} strokeWidth={1.25} />,
    title: 'אתם מחליטים',
    text: 'רק מה שאתם בוחרים נכנס ללוז, ואפשר לשנות אותו בכל רגע.',
  },
];

/**
 * The logged-out screen (/login and /register): a photo hero, four story blocks, the
 * reasons, and a final call to action. Login and register open in a window.
 */
export function LandingPage() {
  const { token } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [modal, setModal] = useState<AuthMode | null>(() =>
    initialAuthModal(location.pathname, location.state),
  );

  if (token) return <Navigate to={redirectTarget(location.state)} replace />;

  const openLogin = () => setModal('login');

  return (
    <div className="lp" dir="rtl">
      <a className="lp-skip" href="#lp-main">
        דלג לתוכן
      </a>
      <header className="lp-nav">
        <span className="lp-wordmark" dir="ltr" translate="no">
          Trip Planner
        </span>
        <nav className="lp-nav-links" aria-label="ניווט בעמוד">
          <a href="#how" onClick={(e) => scrollToId(e, 'how')}>
            איך זה עובד
          </a>
          <a href="#why" onClick={(e) => scrollToId(e, 'why')}>
            למה זה טוב
          </a>
        </nav>
        <button
          type="button"
          className="lp-btn lp-btn-primary lp-btn-sm"
          aria-haspopup="dialog"
          onClick={openLogin}
        >
          התחברות
        </button>
      </header>

      <main id="lp-main">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <img
            className="lp-hero-img"
            src="/landing/hero.jpg"
            width={2400}
            height={1599}
            alt=""
            fetchPriority="high"
            decoding="async"
          />
          <div className="lp-hero-inner">
            <div className="lp-hero-copy">
              <h1 id="lp-hero-title" className="lp-hero-title">
                <span>טיול שמתחיל</span>
                <span>במלון.</span>
              </h1>
              <p className="lp-hero-text">
                בוחרים מלון, מסמנים מה אוהבים, ומקבלים לוז יומי עם מקומות אמיתיים{' '}
                <span className="lp-nowrap">מ-Google Maps.</span>
              </p>
              <div className="lp-hero-actions">
                <button
                  type="button"
                  className="lp-btn lp-btn-primary"
                  aria-haspopup="dialog"
                  onClick={openLogin}
                >
                  התחברות
                </button>
                <a
                  className="lp-down"
                  href="#how"
                  aria-label="לאיך זה עובד"
                  onClick={(e) => scrollToId(e, 'how')}
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 4v15m0 0-6-6m6 6 6-6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </a>
              </div>
            </div>
          </div>
          {isCreditShown(HERO_CREDIT) && (
            <a
              className="lp-credit"
              href={HERO_CREDIT.url}
              target="_blank"
              rel="noopener noreferrer"
              title={HERO_CREDIT.license}
            >
              {HERO_CREDIT.text}
            </a>
          )}
        </section>

        <section id="how" className="lp-stories" aria-labelledby="lp-how-title">
          <h2 id="lp-how-title" className="sr-only">
            איך זה עובד
          </h2>
          {STORIES.map((story, index) => (
            <Reveal key={story.tone} className="lp-story-wrap">
              <article
                className={`lp-story lp-story-${story.tone}${index % 2 ? ' is-flipped' : ''}`}
                aria-labelledby={`lp-story-${index}`}
              >
                <div className="lp-story-copy">
                  <p className="lp-story-step">
                    {story.step}
                    {story.soon && <span className="lp-soon">בקרוב</span>}
                  </p>
                  <h3 id={`lp-story-${index}`} className="lp-story-title">
                    {story.title}
                  </h3>
                  <p className="lp-story-text">{story.text}</p>
                </div>
                <div className="lp-story-visual" aria-hidden="true">
                  {story.visual}
                </div>
              </article>
            </Reveal>
          ))}
        </section>

        <section id="why" className="lp-why" aria-labelledby="lp-why-title">
          <h2 id="lp-why-title" className="lp-display">
            למה זה טוב
          </h2>
          <ul className="lp-reasons">
            {REASONS.map((reason, index) => (
              <li key={reason.title} className="lp-reason-item">
                <Reveal delay={index * 60} className="lp-reason">
                  <span className="lp-reason-icon" aria-hidden="true">
                    {reason.icon}
                  </span>
                  <h3 className="lp-reason-title">{reason.title}</h3>
                  <p className="lp-reason-text">{reason.text}</p>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-final" aria-labelledby="lp-final-title">
          <h2 id="lp-final-title" className="lp-display">
            מוכנים לתכנן?
          </h2>
          <button
            type="button"
            className="lp-btn lp-btn-primary lp-btn-lg"
            aria-haspopup="dialog"
            onClick={openLogin}
          >
            התחברות
          </button>
        </section>
      </main>

      <footer className="lp-footer">Trip Planner · פרויקט אישי</footer>

      {modal && (
        <AuthModal
          mode={modal}
          onModeChange={setModal}
          onClose={() => setModal(null)}
          onSuccess={() => navigate(redirectTarget(location.state), { replace: true })}
        />
      )}
    </div>
  );
}
