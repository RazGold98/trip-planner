import { blockIcon, type BlockType } from '../../utils/blocks';
import { PencilIcon, PlaneLandingIcon, SofaIcon, ZzzIcon } from '../icons/Icons';

const ICONS = {
  'plane-landing': PlaneLandingIcon,
  sofa: SofaIcon,
  zzz: ZzzIcon,
  pencil: PencilIcon,
} as const;

/** The icon of a block type (decorative). */
export function BlockIcon({ type, size = 16 }: { type: BlockType; size?: number }) {
  const Icon = ICONS[blockIcon(type)];
  return <Icon size={size} />;
}
