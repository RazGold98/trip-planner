/** The trip form's optional flight times ("HH:mm"). */

export const FLIGHT_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export const FLIGHT_TEXTS = {
  arrival: 'שעת נחיתה ביום הראשון',
  departure: 'שעת הטיסה חזרה ביום האחרון',
  tooltip: 'אופציונלי. עוזר לנו לבנות לוז שמתחשב בטיסות',
  badTime: 'כתבו שעה בפורמט 14:30',
  sameDayOrder: 'בטיול של יום אחד, הטיסה חזרה צריכה להיות אחרי הנחיתה',
} as const;

export type FlightTimesCheck = { ok: true } | { ok: false; message: string };

/**
 * Checks the two optional times. Empty is fine. On a one-day trip (same start and end
 * date) the flight home must be after the landing.
 */
export function checkFlightTimes(
  arrival: string,
  departure: string,
  startDate: string,
  endDate: string,
): FlightTimesCheck {
  const a = arrival.trim();
  const d = departure.trim();
  if ((a && !FLIGHT_TIME_PATTERN.test(a)) || (d && !FLIGHT_TIME_PATTERN.test(d))) {
    return { ok: false, message: FLIGHT_TEXTS.badTime };
  }
  if (a && d && startDate && startDate === endDate && d <= a) {
    return { ok: false, message: FLIGHT_TEXTS.sameDayOrder };
  }
  return { ok: true };
}
