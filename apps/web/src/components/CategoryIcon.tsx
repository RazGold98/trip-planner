import { categoryGroup } from '../utils/day-summary';
import {
  CoffeeIcon,
  LandmarkIcon,
  MoonIcon,
  MountainIcon,
  TagIcon,
  UtensilsIcon,
} from './icons/Icons';

/** A place category's line icon (decorative): the timeline's and the bank's tiles. */
export function CategoryIcon({ category, size = 22 }: { category: string; size?: number }) {
  if (category === 'coffee_and_cafes') return <CoffeeIcon size={size} />;
  switch (categoryGroup(category)) {
    case 'sights':
      return <LandmarkIcon size={size} />;
    case 'outdoors':
      return <MountainIcon size={size} />;
    case 'food':
      return <UtensilsIcon size={size} />;
    case 'nightlife':
      return <MoonIcon size={size} />;
    default:
      return <TagIcon size={size} />;
  }
}
