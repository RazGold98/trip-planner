import { Logger } from '@nestjs/common';

/** "YYYY-MM-DD" in UTC: the day the daily caps count in. */
export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

const logger = new Logger('DailyCap');

/**
 * One warn line per UTC day for a cap that was reached (or a missing setting), so it shows
 * in the server logs without repeating on every request. Per process, like the caps: a
 * restart may log it again. The message must hold no secrets and no user data.
 */
export class OncePerDayWarning {
  private warnedDay = '';

  constructor(private readonly message: string) {}

  warn(day: string = utcDay()): void {
    if (day === this.warnedDay) return;
    this.warnedDay = day;
    logger.warn(this.message);
  }
}

/** The warning for a daily cap: its setting name and limit. */
export function capReachedWarning(name: string, limit: number): OncePerDayWarning {
  return new OncePerDayWarning(`Daily cap reached: ${name} (limit ${limit})`);
}
