import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DestinationImageCache,
  NEGATIVE_TTL_MS,
  POSITIVE_TTL_MS,
} from './destination-image.schema';
import { type DestinationImage, DestinationImageSource } from './destination-image.types';
import { destinationKey } from './destination-key';

export { destinationKey };

/**
 * Bump when the selection rules change: older cached answers (found or not found)
 * are then looked up again with the new rules. 2 = relevance and scenic scoring (2.13a).
 */
export const DESTINATION_IMAGE_CACHE_VERSION = 2;

export const NO_DESTINATION_IMAGE_MESSAGE = 'No image found for this destination';

/**
 * A destination's photo, cached in MongoDB (found: 30 days, not found: 3 days).
 * Concurrent requests for the same destination share one lookup. Upstream errors
 * are not cached, so the next request tries again.
 */
@Injectable()
export class DestinationImagesService {
  private readonly logger = new Logger(DestinationImagesService.name);
  private readonly inFlight = new Map<string, Promise<DestinationImage | null>>();

  constructor(
    @InjectModel(DestinationImageCache.name)
    private readonly cache: Model<DestinationImageCache>,
    private readonly source: DestinationImageSource,
  ) {}

  async getImage(city: string, country: string | undefined): Promise<DestinationImage> {
    const image = await this.lookup(destinationKey(city, country), city, country);
    if (!image) throw new NotFoundException(NO_DESTINATION_IMAGE_MESSAGE);
    return image;
  }

  private lookup(
    key: string,
    city: string,
    country: string | undefined,
  ): Promise<DestinationImage | null> {
    const running = this.inFlight.get(key);
    if (running) return running;

    const promise = this.cachedOrFetch(key, city, country).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  private async cachedOrFetch(
    key: string,
    city: string,
    country: string | undefined,
  ): Promise<DestinationImage | null> {
    const cached = await this.cache
      .findOne({ key, version: DESTINATION_IMAGE_CACHE_VERSION, expiresAt: { $gt: new Date() } })
      .lean()
      .exec();
    if (cached) return cached.image ?? null;

    const image = await this.source.find(city.trim(), country?.trim() || undefined);
    const now = new Date();
    try {
      await this.cache.updateOne(
        { key },
        {
          $set: {
            version: DESTINATION_IMAGE_CACHE_VERSION,
            image,
            fetchedAt: now,
            expiresAt: new Date(now.getTime() + (image ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS)),
          },
        },
        { upsert: true },
      );
    } catch {
      // The answer is still good; it just is not cached this time.
      this.logger.warn('Could not cache the destination image');
    }
    return image;
  }
}
