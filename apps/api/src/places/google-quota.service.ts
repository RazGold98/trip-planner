import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { capReachedWarning, type OncePerDayWarning, utcDay } from '../common/daily-warning';
import { readPlacesConfig } from './places.config';

export const QUOTA_REACHED_MESSAGE = 'Places quota reached for today';

/**
 * In-memory daily cap shared by every Google call (Places + Geocoding).
 * The count resets when the UTC date changes (midnight UTC).
 *
 * Limits: it lives in process memory, so it resets on restart and is per
 * instance. Good enough as a cost guard for one server; it is not billing.
 */
@Injectable()
export class GoogleQuotaService {
  private readonly maxPerDay: number;
  private day = '';
  private count = 0;
  private readonly reached: OncePerDayWarning;

  constructor(config: ConfigService) {
    this.maxPerDay = readPlacesConfig(config).googleMaxRequestsPerDay;
    this.reached = capReachedWarning('GOOGLE_MAX_REQUESTS_PER_DAY', this.maxPerDay);
  }

  /** Call right before each request to Google. Throws 503 when today's cap is used up. */
  consume(): void {
    this.rollOver();
    if (this.count >= this.maxPerDay) {
      this.reached.warn(this.day);
      throw new ServiceUnavailableException(QUOTA_REACHED_MESSAGE);
    }
    this.count += 1;
  }

  /** Requests counted today (UTC). */
  get used(): number {
    this.rollOver();
    return this.count;
  }

  get limit(): number {
    return this.maxPerDay;
  }

  private rollOver(): void {
    const today = utcDay();
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
  }
}
