import { Transform } from 'class-transformer';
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
import { mapLegacyInterests, trim } from './create-trip.dto';

/**
 * Body of PATCH /trips/:id. Same fields and rules as CreateTripDto, all optional.
 * For hotelAddress, googlePlaceId and notes, an empty string or null removes the value.
 * Keep in sync with CreateTripDto (no @nestjs/mapped-types in this project).
 */
export class UpdateTripDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  destinationCity?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  destinationCountry?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  hotelName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  hotelAddress?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  googlePlaceId?: string | null;

  /** Coordinates of a newly picked hotel. Stored in TripLocation, never on the Trip. */
  @IsOptional()
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @IsLongitude()
  lng?: number;

  @IsOptional()
  @IsISO8601({ strict: true })
  startDate?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  endDate?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(TRIP_PURPOSES, { each: true })
  purposes?: TripPurpose[];

  @IsOptional()
  @Transform(mapLegacyInterests)
  @IsArray()
  @ArrayUnique()
  @IsIn(TRIP_INTERESTS, { each: true })
  interests?: TripInterest[];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(TRIP_NOTES_MAX_LENGTH)
  notes?: string | null;
}
