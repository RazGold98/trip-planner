import type { ReactNode } from 'react';
import {
  CalendarIcon,
  CheckBadgeIcon,
  HeartIcon,
  LayersIcon,
  MapPinIcon,
  NoteIcon,
  SendIcon,
  SparkleIcon,
} from '../icons/Icons';
import { LogoMark } from '../illustrations/LogoMark';
import { Reveal } from './Reveal';
import './LandingSections.css';

type Step = { title: string; text: string; icon: ReactNode; soon?: boolean };

const STEPS: Step[] = [
  {
    title: 'הזנת פרטים',
    text: 'יעד, מלון, תאריכים, תחומי עניין, מטרות הטיול והערות חופשיות.',
    icon: <LogoMark size={40} />,
  },
  {
    title: 'בנק אטרקציות',
    text: 'מקומות מ-Google Maps סביב המלון, מותאמים לטיול שלך.',
    icon: <MapPinIcon size={26} />,
  },
  {
    title: 'בניית לוח זמנים',
    text: 'מסדרים את המקומות לימים של הטיול.',
    icon: <CalendarIcon size={26} />,
    soon: true,
  },
  {
    title: 'הבוט בטלגרם',
    text: 'הטיול המוכן נשלח לבוט "יוני מדריך הטיולים" בטלגרם.',
    icon: <SendIcon size={26} />,
    soon: true,
  },
];

/** Only things that are true today. */
const BENEFITS: { title: string; text: string; icon: ReactNode }[] = [
  {
    title: 'מקומות אמיתיים',
    text: 'כל המקומות מגיעים מ-Google Maps. הבינה המלאכותית רק מציעה מה לחפש, ולא ממציאה מקומות.',
    icon: <MapPinIcon size={22} />,
  },
  {
    title: 'מותאם לטיול שלך',
    text: 'החיפוש מותאם ליעד, למלון, לתחומי העניין, למטרות הטיול ולהערות שכתבת.',
    icon: <SparkleIcon size={22} />,
  },
  {
    title: 'סימון ברור',
    text: 'מקום שאומת מול Google מסומן "מאומת", ומקום שנמצא בחיפוש המותאם לך מסומן בהתאם.',
    icon: <CheckBadgeIcon size={22} />,
  },
  {
    title: 'אתם מחליטים',
    text: 'אתם בוחרים את תחומי העניין ואת המרחק מהמלון, ומסננים לפי מה שמעניין אתכם.',
    icon: <HeartIcon size={22} />,
  },
  {
    title: 'הכול במקום אחד',
    text: 'פרטי הטיול, המלון והאטרקציות סביבו, בעמוד אחד לכל טיול.',
    icon: <LayersIcon size={22} />,
  },
  {
    title: 'בעברית, בפשטות',
    text: 'ממשק בעברית, ברור ופשוט לשימוש.',
    icon: <NoteIcon size={22} />,
  },
];

/** The white landing sections below the login card. */
export function LandingSections({ onStart }: { onStart: () => void }) {
  return (
    <div className="landing-sections">
      <section className="landing-section landing-about" aria-labelledby="landing-about-title">
        <Reveal>
          <h2 id="landing-about-title" className="landing-heading">
            מה זה Trip Planner?
          </h2>
          <p className="landing-lead">
            Trip Planner עוזר לתכנן טיול סביב המלון שלך. מזינים יעד, מלון ותחומי עניין, ומקבלים
            במקום אחד אטרקציות שמתאימות לך, קרוב למקום שבו אתם ישנים.
          </p>
        </Reveal>
      </section>

      <section className="landing-section" aria-labelledby="landing-steps-title">
        <Reveal>
          <h2 id="landing-steps-title" className="landing-heading">
            איך זה עובד?
          </h2>
        </Reveal>
        <ol className="landing-steps">
          {STEPS.map((step, index) => (
            <li key={step.title} className="landing-step-item">
              <Reveal delay={index * 90} className="landing-step">
                <span className="landing-step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="landing-step-icon" aria-hidden="true">
                  {step.icon}
                </span>
                <h3 className="landing-step-title">
                  {step.title}
                  {step.soon && <span className="landing-soon">בקרוב</span>}
                </h3>
                <p className="landing-step-text">{step.text}</p>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-section" aria-labelledby="landing-benefits-title">
        <Reveal>
          <h2 id="landing-benefits-title" className="landing-heading">
            למה זה טוב?
          </h2>
        </Reveal>
        <ul className="landing-benefits">
          {BENEFITS.map((benefit, index) => (
            <li key={benefit.title}>
              <Reveal delay={(index % 3) * 80} className="landing-benefit">
                <span className="landing-benefit-icon" aria-hidden="true">
                  {benefit.icon}
                </span>
                <h3 className="landing-benefit-title">{benefit.title}</h3>
                <p className="landing-benefit-text">{benefit.text}</p>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section className="landing-section landing-cta" aria-labelledby="landing-cta-title">
        <Reveal className="landing-cta-card">
          <h2 id="landing-cta-title" className="landing-heading">
            מוכנים לתכנן את הטיול הבא?
          </h2>
          <p className="landing-lead">נרשמים או מתחברים, ומתחילים מהיעד והמלון.</p>
          <button type="button" className="btn btn-primary landing-cta-button" onClick={onStart}>
            להתחברות או הרשמה
          </button>
        </Reveal>
      </section>
    </div>
  );
}
