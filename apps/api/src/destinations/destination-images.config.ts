import type { ConfigService } from '@nestjs/config';

export const DESTINATION_IMAGE_PROVIDERS = ['wikimedia', 'off'] as const;
export type DestinationImageProviderName = (typeof DESTINATION_IMAGE_PROVIDERS)[number];

/** Requests per user per minute on GET /destinations/image. */
export const DESTINATION_IMAGES_RATE_LIMIT_PER_MINUTE = 30;

export type DestinationImagesConfig = {
  provider: DestinationImageProviderName;
  /** Email or URL for the Wikimedia User-Agent (their policy asks for contact details). */
  contact: string | undefined;
};

export function readDestinationImagesConfig(config: ConfigService): DestinationImagesConfig {
  const provider = config.get<string>('DESTINATION_IMAGES')?.trim();
  return {
    provider: provider === 'wikimedia' ? 'wikimedia' : 'off',
    contact: config.get<string>('DESTINATION_IMAGES_CONTACT')?.trim() || undefined,
  };
}
