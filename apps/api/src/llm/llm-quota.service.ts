import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { capReachedWarning, type OncePerDayWarning, utcDay } from '../common/daily-warning';
import { readLlmConfig } from './llm.config';

export const LLM_QUOTA_REACHED_MESSAGE = 'LLM quota reached for today';

/**
 * In-memory daily cap on real LLM requests (each HTTP attempt, retries included).
 * Resets when the UTC date changes. Like GoogleQuotaService it is per process and
 * resets on restart: a cost guard for one server, not billing.
 */
@Injectable()
export class LlmQuotaService {
  private readonly maxPerDay: number;
  private day = '';
  private count = 0;
  private readonly reached: OncePerDayWarning;

  constructor(config: ConfigService) {
    this.maxPerDay = readLlmConfig(config).maxRequestsPerDay;
    this.reached = capReachedWarning('LLM_MAX_REQUESTS_PER_DAY', this.maxPerDay);
  }

  /** Call right before each request to the LLM API. Throws 503 when today's cap is used up. */
  consume(): void {
    this.rollOver();
    if (this.count >= this.maxPerDay) {
      this.reached.warn(this.day);
      throw new ServiceUnavailableException(LLM_QUOTA_REACHED_MESSAGE);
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
