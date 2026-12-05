import { interestGroups } from '../i18n/trip-labels';

/** Interest -> its group key (sights, outdoors, food, nightlife, other), for the color dot. */
const GROUP_BY_INTEREST = new Map(
  interestGroups.flatMap((group) => group.interests.map((interest) => [interest, group.key])),
);

/** The category color dot (styles: .bank-dot in AttractionsBank.css). */
export function CategoryDot({ category }: { category: string }) {
  const group = GROUP_BY_INTEREST.get(category) ?? 'other';
  return <span className={`bank-dot bank-dot-${group}`} aria-hidden="true" />;
}
