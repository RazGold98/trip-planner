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
  MaxLength,
} from 'class-validator';
import {
  TRIP_INTERESTS,
  TRIP_NOTES_MAX_LENGTH,
  TRIP_PURPOSES,
  type TripInterest,
  type TripPurpose,
} from '../trip-options';

/** Trims strings before validation, so "   " fails @IsNotEmpty. */
const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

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

  @IsArray()
  @ArrayUnique()
  @IsIn(TRIP_INTERESTS, { each: true })
  interests: TripInterest[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(TRIP_NOTES_MAX_LENGTH)
  notes?: string;
}
