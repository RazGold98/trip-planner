/**
 * When a place counts as verified (and is shown): it has a Google place id, a name and
 * coordinates, and Google says it is OPERATIONAL. Anything else is hidden and counted.
 */

export const VERIFICATION_REASONS = [
  'CLOSED_PERMANENTLY',
  'CLOSED_TEMPORARILY',
  'STATUS_UNKNOWN',
  'MISSING_DATA',
] as const;
export type VerificationReason = (typeof VERIFICATION_REASONS)[number];

export type VerificationInput = {
  id?: string;
  name?: string;
  lat?: number;
  lng?: number;
  /** Google's businessStatus, e.g. OPERATIONAL, CLOSED_TEMPORARILY, FUTURE_OPENING. */
  businessStatus?: string;
};

export type VerificationResult =
  { verified: true } | { verified: false; reason: VerificationReason };

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** The rule. Missing data wins over the status (a place we cannot identify or locate). */
export function verifyPlace(input: VerificationInput): VerificationResult {
  if (
    !input.id?.trim() ||
    !input.name?.trim() ||
    !isFiniteNumber(input.lat) ||
    !isFiniteNumber(input.lng)
  ) {
    return { verified: false, reason: 'MISSING_DATA' };
  }
  switch (input.businessStatus) {
    case 'OPERATIONAL':
      return { verified: true };
    case 'CLOSED_PERMANENTLY':
      return { verified: false, reason: 'CLOSED_PERMANENTLY' };
    case 'CLOSED_TEMPORARILY':
      return { verified: false, reason: 'CLOSED_TEMPORARILY' };
    default:
      // Missing, BUSINESS_STATUS_UNSPECIFIED, FUTURE_OPENING or anything new.
      return { verified: false, reason: 'STATUS_UNKNOWN' };
  }
}

/** A place that failed the rule: its Google id (when it has one) and why. Never sent out. */
export type FilteredPlace = { id?: string; reason: VerificationReason };

/** What the attractions response says about hidden places: numbers only. */
export type FilteredOutSummary = {
  total: number;
  byReason: {
    closedPermanently: number;
    closedTemporarily: number;
    /** Status missing, unspecified or not yet open. */
    unknown: number;
    /** No id, name or coordinates. */
    missingData: number;
  };
};

const SUMMARY_KEY: Record<VerificationReason, keyof FilteredOutSummary['byReason']> = {
  CLOSED_PERMANENTLY: 'closedPermanently',
  CLOSED_TEMPORARILY: 'closedTemporarily',
  STATUS_UNKNOWN: 'unknown',
  MISSING_DATA: 'missingData',
};

/** Counts by reason; the same place id counts once (it can come from several searches). */
export function summarizeFiltered(filtered: readonly FilteredPlace[]): FilteredOutSummary {
  const summary: FilteredOutSummary = {
    total: 0,
    byReason: { closedPermanently: 0, closedTemporarily: 0, unknown: 0, missingData: 0 },
  };
  const seen = new Set<string>();
  for (const item of filtered) {
    if (item.id) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
    }
    summary.total += 1;
    summary.byReason[SUMMARY_KEY[item.reason]] += 1;
  }
  return summary;
}
