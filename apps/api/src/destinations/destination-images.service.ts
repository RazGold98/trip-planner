import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import { TripLocation } from '../trips/trip-location.schema';
import { Trip } from '../trips/trip.schema';
import { type DestinationImageQuery, runImageChain } from './destination-image-chain';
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

/** GET /destinations/image parameters, after validation. */
export type DestinationImageRequest = DestinationImageQuery & { tripId?: string };

/** The cache key: city|country, plus the extras only when there are any (old keys stay valid). */
export function destinationImageKey(query: DestinationImageQuery): string {
  const base = destinationKey(query.city, query.country);
  const extras: string[] = [];
  if (query.cityEn || query.countryEn) {
    extras.push(`en:${destinationKey(query.cityEn ?? '', query.countryEn)}`);
  }
  if (query.lat !== undefined && query.lng !== undefined) {
    // About 1 km: the same city shares an entry.
    extras.push(`@${query.lat.toFixed(2)},${query.lng.toFixed(2)}`);
  }
  return extras.length ? `${base}|${extras.join('|')}` : base;
}

/**
 * A destination's photo, cached in MongoDB (found: 30 days, not found: 6 hours).
 * The lookup is a chain (destination-image-chain.ts): the name as given, the Latin name,
 * the coordinates, then the country. With a tripId of the user's own trip, missing extras
 * are filled from what the trip already stores (canonical fields, or the hotel's
 * coordinates); never a new Google request.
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
    @InjectModel(Trip.name) private readonly trips: Model<Trip>,
    @InjectModel(TripLocation.name) private readonly locations: Model<TripLocation>,
  ) {}

  async getImage(request: DestinationImageRequest, userId?: string): Promise<DestinationImage> {
    const { tripId, ...given } = request;
    const query = clean(tripId && userId ? await this.withTrip(given, tripId, userId) : given);
    const image = await this.lookup(destinationImageKey(query), query);
    if (!image) throw new NotFoundException(NO_DESTINATION_IMAGE_MESSAGE);
    return image;
  }

  /**
   * Fills missing extras from the user's own trip: its canonical names and coordinates,
   * else the stored hotel coordinates. Another user's (or an unknown) trip adds nothing.
   */
  private async withTrip(
    query: DestinationImageQuery,
    tripId: string,
    userId: string,
  ): Promise<DestinationImageQuery> {
    if (!isValidObjectId(tripId) || !isValidObjectId(userId)) return query;
    const trip = await this.trips
      .findOne({ _id: tripId, userId })
      .select(
        'destinationCityEn destinationCountryEn destinationLat destinationLng destinationLocationExpiresAt',
      )
      .lean()
      .exec();
    if (!trip) return query;

    const filled: DestinationImageQuery = { ...query };
    filled.cityEn ??= trip.destinationCityEn || undefined;
    filled.countryEn ??= trip.destinationCountryEn || undefined;
    if (filled.lat === undefined || filled.lng === undefined) {
      const fresh =
        trip.destinationLat !== undefined &&
        trip.destinationLng !== undefined &&
        (!trip.destinationLocationExpiresAt || trip.destinationLocationExpiresAt > new Date());
      if (fresh) {
        filled.lat = trip.destinationLat;
        filled.lng = trip.destinationLng;
      } else {
        const location = await this.locations
          .findOne({ tripId: trip._id, expiresAt: { $gt: new Date() } })
          .lean()
          .exec();
        if (location) {
          filled.lat = location.lat;
          filled.lng = location.lng;
        }
      }
    }
    return filled;
  }

  private lookup(key: string, query: DestinationImageQuery): Promise<DestinationImage | null> {
    const running = this.inFlight.get(key);
    if (running) return running;

    const promise = this.cachedOrFetch(key, query).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, promise);
    return promise;
  }

  private async cachedOrFetch(
    key: string,
    query: DestinationImageQuery,
  ): Promise<DestinationImage | null> {
    const now = new Date();
    const cached = await this.cache
      .findOne({ key, version: DESTINATION_IMAGE_CACHE_VERSION, expiresAt: { $gt: now } })
      .lean()
      .exec();
    // "No image" is trusted for 6 hours only, also for entries stored with the old 3 days.
    const negativeExpired =
      cached && !cached.image && cached.fetchedAt.getTime() + NEGATIVE_TTL_MS <= now.getTime();
    if (cached && !negativeExpired) return cached.image ?? null;

    // Throws when no step found an image and one failed: nothing is cached then.
    const { image, step } = await runImageChain(this.source, query);
    if (step && step !== 'name') this.logger.log(`destination image found by the ${step} step`);
    const fetchedAt = new Date();
    try {
      await this.cache.updateOne(
        { key },
        {
          $set: {
            version: DESTINATION_IMAGE_CACHE_VERSION,
            image,
            fetchedAt,
            expiresAt: new Date(fetchedAt.getTime() + (image ? POSITIVE_TTL_MS : NEGATIVE_TTL_MS)),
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

/** Trimmed names; empty extras dropped. */
function clean(query: DestinationImageQuery): DestinationImageQuery {
  const text = (value: string | undefined) => value?.trim() || undefined;
  return {
    city: query.city.trim(),
    country: text(query.country),
    cityEn: text(query.cityEn),
    countryEn: text(query.countryEn),
    // Coordinates count only as a pair.
    ...(query.lat !== undefined && query.lng !== undefined
      ? { lat: query.lat, lng: query.lng }
      : {}),
  };
}
