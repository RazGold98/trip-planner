/**
 * Credits for the app's own background photos. The names and photo ids come from the
 * downloaded files' names; check them on the Pexels pages. An empty `text` (or `url`)
 * hides the credit line.
 */
export type PhotoCreditData = {
  readonly text: string;
  readonly url: string;
  readonly license: string;
};

/** The landing hero photo (public/landing/hero.jpg). */
export const HERO_CREDIT: PhotoCreditData = {
  text: 'תמונה: Pok Rie · Pexels',
  url: 'https://www.pexels.com/photo/2355321/',
  license: 'Pexels License',
};

/** The new-trip / edit-trip page background (public/backgrounds/trip-form.jpg / .webp). */
export const TRIP_FORM_CREDIT: PhotoCreditData = {
  text: 'Stephen Leonardi · Pexels',
  url: 'https://www.pexels.com/photo/38247075/',
  license: 'Pexels License',
};

/** A credit is shown only with text and an https link. */
export function isCreditShown(credit: PhotoCreditData): boolean {
  return credit.text.trim() !== '' && /^https:\/\/\S+$/.test(credit.url);
}
