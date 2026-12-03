/** Explanations shown when hovering, focusing or tapping a badge on an attraction card. */
export const BADGE_TOOLTIPS = {
  personalized:
    'המקום הזה נמצא בחיפוש שהותאם במיוחד לטיול שלך: לפי היעד, המלון, תחומי העניין, מטרות הטיול וההערות החופשיות שכתבת.',
  verified: 'המקום נמצא ב-Google Maps ופרטיו אומתו מול Google.',
  /** No "לא מאומת" badge is shown today; kept here for when one is added. */
  unverified: 'לא הצלחנו לאמת את המקום מול Google. כדאי לבדוק אותו לפני שמתכננים סביבו.',
} as const;
