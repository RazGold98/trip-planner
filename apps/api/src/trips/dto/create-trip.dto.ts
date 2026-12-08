import { Transform, type TransformFnParams } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsISO8601,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  isLegacyInterest,
  normalizeInterests,
  TRIP_INTERESTS,
  TRIP_NOTES_MAX_LENGTH,
  TRIP_PURPOSES,
  TRIP_TIME_PATTERN,
  type TripInterest,
  type TripPurpose,
} from '../trip-options';

/** Trims strings before validation, so "   " fails @IsNotEmpty. */
export const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Maps removed interest values (e.g. fine_dining) to current ones, so old clients still work.
 * Only duplicates created by that mapping are dropped; real duplicates still fail @ArrayUnique.
 */
/** An empty time ("") means no time (null). */
export const emptyToNull = ({ value }: TransformFnParams): unknown => (value === '' ? null : value);

export const mapLegacyInterests = ({ value }: TransformFnParams): unknown => {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return value;
  const hasLegacy = value.some(isLegacyInterest);
  return hasLegacy ? normalizeInterests(value) : value;
};

export class CreateTripDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  destinationCity: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  destinationCountry: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  hotelName: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  hotelAddress?: string;

  /** Google place id of the picked hotel. Stored on the trip. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  googlePlaceId?: string;

  /** Hotel coordinates from the picked hotel. Stored in TripLocation, never on the Trip. */
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  /** ISO 8601 date string, e.g. "2026-12-01" or "2026-12-01T00:00:00.000Z". */
  @IsISO8601({ strict: true })
  startDate: string;

  /** ISO 8601 date string. */
  @IsISO8601({ strict: true })
  endDate: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(TRIP_PURPOSES, { each: true })
  purposes: TripPurpose[];

  @Transform(mapLegacyInterests)
  @IsArray()
  @ArrayUnique()
  @IsIn(TRIP_INTERESTS, { each: true })
  interests: TripInterest[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(TRIP_NOTES_MAX_LENGTH)
  notes?: string;

  /** Optional landing time on the first day, "HH:mm" (null or "" = none). */
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @Matches(TRIP_TIME_PATTERN, { message: 'arrivalTime must be HH:mm' })
  arrivalTime?: string | null;

  /** Optional flight-home time on the last day, "HH:mm" (null or "" = none). */
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @Matches(TRIP_TIME_PATTERN, { message: 'departureTime must be HH:mm' })
  departureTime?: string | null;
}
