import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { readDestinationImagesConfig } from '../destinations/destination-images.config';
import {
  DailyCap,
  PlaceDetailsService,
  type ThumbnailResult,
} from '../places/place-details.service';
import type { Place } from '../places/place.types';
import { readPlacesConfig } from '../places/places.config';
import { isWikimediaPhotoCategory } from './place-photo-categories';
import { NONE_TTL_MS, PlacePhoto, WIKIMEDIA_REVALIDATE_MS } from './place-photo.schema';
import {
  PlacePhotoLookup,
  type PlacePhotoQuery,
  type WikimediaPlacePhoto,
} from './place-photo.types';

/** The whole Wikimedia lookup (all its requests) must answer within this. */
export const LOOKUP_TIMEOUT_MS = 3_000;
/** After a failed lookup, the place is not tried again for this long (Google meanwhile). */
export const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000;
/** At most this many Wikimedia lookups at the same time (the others wait their turn). */
export const MAX_CONCURRENT_LOOKUPS = 2;
/** WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY: new lookups a day; then Google until tomorrow. */
export const DEFAULT_WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY = 300;

/** The daily cap on new Wikimedia lookups (a positive whole number, else the default). */
export function readPlaceLookupsCap(config: ConfigService | undefined): number {
  const value = Number(String(config?.get('WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY') ?? '').trim());
  return Number.isInteger(value) && value > 0 ? value : DEFAULT_WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY;
}

/** Runs tasks with at most `max` at once; the others wait in order. */
class Slots {
  private active = 0;
  private readonly waiting: (() => void)[] = [];
  constructor(private readonly max: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    while (this.active >= this.max)
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

/** A Wikimedia photo, with the credit the page shows next to it. */
export type WikimediaThumbnail = {
  available: true;
  source: 'wikimedia';
  url: string;
  width: number;
  height: number;
  credit: { author: string; license: string; licenseUrl: string | null; sourceUrl: string };
};

/** GET /trips/:id/places/:placeId/thumbnail */
export type PlaceThumbnailResult = WikimediaThumbnail | ThumbnailResult;

/** undefined: the lookup failed or was not run (never stored, Google meanwhile). */
type LookupOutcome = WikimediaPlacePhoto | null | undefined;

/**
 * Timeline thumbnails, Wikimedia first and Google as the fallback:
 *  1. a stored Wikimedia photo is returned with no external call;
 *  2. a fresh stored "none", or a category Wikimedia rarely has (restaurants, bars...),
 *     goes to Google (PlaceDetailsService: its flag, cap and memory cache unchanged);
 *  3. otherwise Wikimedia is looked up (≤ 3 s) and the answer, photo or "none", stored.
 *     A failure is not stored: Google this time, Wikimedia again later.
 * Wikimedia is used only with DESTINATION_IMAGES=wikimedia and PLACES_PROVIDER=google.
 */
@Injectable()
export class PlacePhotosService {
  private readonly logger = new Logger(PlacePhotosService.name);
  private readonly inFlight = new Map<string, Promise<LookupOutcome>>();
  private readonly retryAfter = new Map<string, number>();
  private readonly slots = new Slots(MAX_CONCURRENT_LOOKUPS);
  readonly lookupsCap: DailyCap;
  readonly wikimediaOn: boolean;

  constructor(
    @InjectModel(PlacePhoto.name) private readonly photos: Model<PlacePhoto>,
    private readonly lookup: PlacePhotoLookup,
    private readonly placeDetails: PlaceDetailsService,
    @Optional() config?: ConfigService,
  ) {
    this.wikimediaOn = config
      ? readDestinationImagesConfig(config).provider === 'wikimedia' &&
        readPlacesConfig(config).provider === 'google'
      : false;
    this.lookupsCap = new DailyCap(
      readPlaceLookupsCap(config),
      'WIKIMEDIA_PLACE_LOOKUPS_MAX_PER_DAY',
    );
  }

  /** A place's thumbnail; `place` is what the server sent for the trip (never stored). */
  async getThumbnail(place: Place): Promise<PlaceThumbnailResult> {
    if (!this.placeDetails.thumbnailsOn) return { available: false, reason: 'OFF' };
    if (!this.wikimediaOn || !isWikimediaPhotoCategory(place.category)) {
      return this.placeDetails.getThumbnail(place.id);
    }

    const stored = await this.stored(place.id);
    const age = stored ? Date.now() - stored.checkedAt.getTime() : Infinity;
    if (stored?.source === 'wikimedia' && age < WIKIMEDIA_REVALIDATE_MS) {
      return wikimediaThumbnail(stored as WikimediaPlacePhoto);
    }
    if (stored?.source === 'none' && age < NONE_TTL_MS) {
      return this.placeDetails.getThumbnail(place.id);
    }

    const found = await this.lookupOnce(place);
    if (found === undefined) {
      // Failed: an old photo is still good meanwhile; else Google, and Wikimedia again later.
      return stored?.source === 'wikimedia'
        ? wikimediaThumbnail(stored as WikimediaPlacePhoto)
        : this.placeDetails.getThumbnail(place.id);
    }
    await this.save(place.id, found);
    return found ? wikimediaThumbnail(found) : this.placeDetails.getThumbnail(place.id);
  }

  private async stored(placeId: string): Promise<PlacePhoto | null> {
    try {
      return await this.photos.findOne({ placeId }).lean<PlacePhoto>().exec();
    } catch (err) {
      this.logger.warn(`place photo read failed (${(err as Error)?.name ?? 'Error'})`);
      return null;
    }
  }

  private async save(placeId: string, photo: WikimediaPlacePhoto | null): Promise<void> {
    const doc: PlacePhoto = photo
      ? { placeId, source: 'wikimedia', ...photo, checkedAt: new Date() }
      : { placeId, source: 'none', checkedAt: new Date() };
    try {
      await this.photos.replaceOne({ placeId }, doc, { upsert: true }).exec();
    } catch (err) {
      this.logger.warn(`place photo save failed (${(err as Error)?.name ?? 'Error'})`);
    }
  }

  /**
   * One lookup per place at a time, at most LOOKUP_TIMEOUT_MS once it starts; undefined
   * when it failed, or when today's cap is spent (not counted as a failure).
   */
  private lookupOnce(place: Place): Promise<LookupOutcome> {
    if ((this.retryAfter.get(place.id) ?? 0) > Date.now()) return Promise.resolve(undefined);
    const running = this.inFlight.get(place.id);
    if (running) return running;
    try {
      this.lookupsCap.consume();
    } catch {
      return Promise.resolve(undefined);
    }
    const promise = this.limited({ name: place.name, lat: place.lat, lng: place.lng })
      .then((photo): LookupOutcome => {
        this.retryAfter.delete(place.id);
        return photo;
      })
      .catch((err: unknown): LookupOutcome => {
        this.logger.warn(
          `Wikimedia place photo lookup failed (${(err as Error)?.name ?? 'Error'})`,
        );
        this.retryAfter.set(place.id, Date.now() + RETRY_AFTER_FAILURE_MS);
        return undefined;
      })
      .finally(() => this.inFlight.delete(place.id));
    this.inFlight.set(place.id, promise);
    return promise;
  }

  /**
   * The lookup in one of the MAX_CONCURRENT_LOOKUPS slots. The answer comes within
   * LOOKUP_TIMEOUT_MS of the start; the slot is held until the requests really end (the
   * client's own timeout bounds them).
   */
  private limited(query: PlacePhotoQuery): Promise<WikimediaPlacePhoto | null> {
    return new Promise((resolve, reject) => {
      void this.slots.run(async () => {
        const find = this.lookup.find(query);
        withTimeout(find, LOOKUP_TIMEOUT_MS).then(resolve, reject);
        await find.catch(() => undefined);
      });
    });
  }
}

export class LookupTimeoutError extends Error {
  name = 'LookupTimeoutError';
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new LookupTimeoutError()), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function wikimediaThumbnail(photo: WikimediaPlacePhoto): WikimediaThumbnail {
  return {
    available: true,
    source: 'wikimedia',
    url: photo.thumbUrl,
    width: photo.width,
    height: photo.height,
    credit: {
      author: photo.author,
      license: photo.license,
      licenseUrl: photo.licenseUrl ?? null,
      sourceUrl: photo.filePageUrl,
    },
  };
}
