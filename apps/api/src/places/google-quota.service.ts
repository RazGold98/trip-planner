import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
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

  constructor(config: ConfigService) {
    this.maxPerDay = readPlacesConfig(config).googleMaxRequestsPerDay;
  }

  /** Call right before each request to Google. Throws 503 when today's cap is used up. */
  consume(): void {
    this.rollOver();
    if (this.count >= this.maxPerDay) {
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
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD in UTC
    if (today !== this.day) {
      this.day = today;
      this.count = 0;
    }
  }
}
