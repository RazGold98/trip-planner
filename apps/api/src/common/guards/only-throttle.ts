import { SkipThrottle } from '@nestjs/throttler';

/** Every named throttler (app.module.ts). A guarded route applies all of them unless skipped. */
export const THROTTLER_NAMES = [
  'auth',
  'destinations',
  'descriptions',
  'details',
  'photos',
  'schedule',
  'resolve',
  'telegram',
  'telegramWebhook',
  'placeSearch',
  'customPlaces',
  'generate',
  'destinationSearch',
] as const;
export type ThrottlerName = (typeof THROTTLER_NAMES)[number];

/** Apply only the `name` throttler on this route or controller (skip the others). */
export function OnlyThrottle(name: ThrottlerName) {
  return SkipThrottle(
    Object.fromEntries(
      THROTTLER_NAMES.filter((other) => other !== name).map((other) => [other, true]),
    ),
  );
}
