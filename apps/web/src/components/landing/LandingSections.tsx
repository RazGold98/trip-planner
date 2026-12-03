import type { ReactNode } from 'react';
import {
  CheckBadgeIcon,
  HeartIcon,
  LayersIcon,
  MapPinIcon,
  NoteIcon,
  SparkleIcon,
} from '../icons/Icons';
import { Reveal } from './Reveal';
import { AttractionsMock, PhoneChatMock, ScheduleMock, TripFormMock } from './StepMocks';
import './LandingSections.css';

type Step = { title: string; text: string[]; visual: ReactNode; soon?: boolean };

const STEPS: Step[] = [
  {
    title: 'הזנת פרטים',
    text: [
      'מתחילים ביעד ובמלון: מקלידים את שם המלון ובוחרים אותו מהרשימה.',
      'מוסיפים תאריכים, תחומי עניין ומטרות טיול, ואפשר גם הערות חופשיות, כמו "טסים עם תינוק".',
    ],
    visual: <TripFormMock />,
  },
  {
    title: 'בנק אטרקציות',
    text: [
      'מקבלים מקומות אמיתיים מ-Google Maps סביב המלון, עם המרחק מהמלון.',
      'אפשר לסנן לפי קטגוריה ולשנות את הרדיוס.',
      'מקומות שנמצאו בחיפוש שהותאם לטיול שלך מסומנים "מותאם לטיול שלך".',
    ],
    visual: <AttractionsMock />,
  },
  {
    title: 'לוח זמנים',
    text: [
      'בקרוב: תוכלו לסדר את המקומות שבחרתם לפי ימי הטיול, יום אחר יום.',
      'השלב הזה עוד לא זמין.',
    ],
    visual: <ScheduleMock />,
    soon: true,
  },
  {
    title: 'הבוט בטלגרם',
    text: [
      'בקרוב: הבוט "יוני מדריך הטיולים" ישלח לכם בטלגרם את התוכנית של כל יום.',
      'השלב הזה עוד לא זמין.',
    ],
    visual: <PhoneChatMock />,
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
        <ol className="landing-flow">
          {STEPS.map((step, index) => (
            <li key={step.title} className="landing-row">
              <Reveal className="landing-row-inner">
                <div className="landing-row-text">
                  <span className="landing-step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3 className="landing-row-title">
                    {step.title}
                    {step.soon && <span className="landing-soon">בקרוב</span>}
                  </h3>
                  {step.text.map((line) => (
                    <p key={line} className="landing-row-line">
                      {line}
                    </p>
                  ))}
                </div>
                {/* Illustration only; the text says the same thing. */}
                <div className="landing-row-visual" aria-hidden="true">
                  {step.visual}
                </div>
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
