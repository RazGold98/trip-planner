/** Non-place schedule blocks: their Hebrew labels and icons (pure, no React). */

export const BLOCK_TYPES = ['AIRPORT_ARRIVAL', 'REST', 'NAP', 'CUSTOM'] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

/** Icon names (components in icons/Icons.tsx). */
export type BlockIcon = 'plane-landing' | 'sofa' | 'zzz' | 'pencil';

export const MAX_BLOCK_TITLE_LENGTH = 40;

const META: Record<BlockType, { label: string; icon: BlockIcon }> = {
  AIRPORT_ARRIVAL: { label: 'הגעה מהשדה', icon: 'plane-landing' },
  REST: { label: 'מנוחה', icon: 'sofa' },
  NAP: { label: 'שנ״צ', icon: 'zzz' },
  CUSTOM: { label: 'בלוק חופשי', icon: 'pencil' },
};

export function blockLabel(type: BlockType): string {
  return META[type].label;
}

export function blockIcon(type: BlockType): BlockIcon {
  return META[type].icon;
}

/** What a block row shows: the custom title, or the type's label. */
export function blockTitle(block: { blockType: BlockType; title?: string }): string {
  return block.blockType === 'CUSTOM' && block.title ? block.title : blockLabel(block.blockType);
}

export function isBlockType(value: unknown): value is BlockType {
  return typeof value === 'string' && (BLOCK_TYPES as readonly string[]).includes(value);
}

/** Plain text: control characters become spaces, spaces collapsed, trimmed, at most 40. */
export function cleanBlockTitle(title: string): string {
  return Array.from(
    title
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
    .slice(0, MAX_BLOCK_TITLE_LENGTH)
    .join('')
    .trim();
}
