import { Transform, type TransformFnParams, Type } from 'class-transformer';
import {
  IsLatitude,
  IsLongitude,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { NO_CONTROL_CHARS } from '../../places/dto/destination-search.dto';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

const NO_CONTROL_MESSAGE = 'must not contain control characters';

/**
 * GET /destinations/image?city=&country=[&cityEn=&countryEn=&lat=&lng=&tripId=]
 * city/country as before; the rest are optional extras for the fallback chain.
 * lat and lng come together.
 */
export class DestinationImageQuery {
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  @Matches(NO_CONTROL_CHARS, { message: `city ${NO_CONTROL_MESSAGE}` })
  city: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  @Matches(NO_CONTROL_CHARS, { message: `country ${NO_CONTROL_MESSAGE}` })
  country?: string;

  /** The English / Latin city name. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  @Matches(NO_CONTROL_CHARS, { message: `cityEn ${NO_CONTROL_MESSAGE}` })
  cityEn?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 100)
  @Matches(NO_CONTROL_CHARS, { message: `countryEn ${NO_CONTROL_MESSAGE}` })
  countryEn?: string;

  @ValidateIf((query: DestinationImageQuery) => query.lat !== undefined || query.lng !== undefined)
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLatitude()
  lat?: number;

  @ValidateIf((query: DestinationImageQuery) => query.lat !== undefined || query.lng !== undefined)
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLongitude()
  lng?: number;

  /** The user's own trip: missing extras are filled from what it stores. */
  @IsOptional()
  @IsMongoId()
  tripId?: string;
}
