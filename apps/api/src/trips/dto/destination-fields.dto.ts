import { Transform, Type } from 'class-transformer';
import {
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
} from 'class-validator';
import { NO_CONTROL_CHARS } from '../../places/dto/destination-search.dto';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';
import { emptyToNull, trim } from './create-trip.dto.shared';

/** Most characters in a canonical city or country name. */
export const DESTINATION_NAME_MAX = 100;

/**
 * The canonical destination picked in the trip form's city search (all optional; old trips
 * have none). With destinationPlaceId, the Hebrew names and the coordinates are required
 * (checked in TripsService); the city and country fields are then filled from the Hebrew names.
 */
export class DestinationFieldsDto {
  /** Google place id of the city. "" or null (PATCH) removes the canonical destination. */
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @Matches(PLACE_ID_PATTERN, { message: 'destinationPlaceId must be a valid place id' })
  destinationPlaceId?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, DESTINATION_NAME_MAX)
  @Matches(NO_CONTROL_CHARS, { message: 'destinationCityHe must be plain text' })
  destinationCityHe?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, DESTINATION_NAME_MAX)
  @Matches(NO_CONTROL_CHARS, { message: 'destinationCityEn must be plain text' })
  destinationCityEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, DESTINATION_NAME_MAX)
  @Matches(NO_CONTROL_CHARS, { message: 'destinationCountryHe must be plain text' })
  destinationCountryHe?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, DESTINATION_NAME_MAX)
  @Matches(NO_CONTROL_CHARS, { message: 'destinationCountryEn must be plain text' })
  destinationCountryEn?: string;

  /** ISO 3166-1 alpha-2, e.g. "BR". */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'destinationCountryCode must be two capital letters' })
  destinationCountryCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLatitude()
  destinationLat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLongitude()
  destinationLng?: number;
}
