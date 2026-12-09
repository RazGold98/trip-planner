import { Transform, type TransformFnParams } from 'class-transformer';
import {
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Query text to a number ("x" becomes NaN, which IsNumber rejects). Not @Type: this file is
 * also loaded without reflect-metadata (through PLACE_ID_PATTERN), and @Type needs it.
 */
const toNumber = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

/** BCP-47 language such as "en", "he" or "en-US". */
const LANGUAGE_PATTERN = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;

/** Google place ids: letters, digits, "_" and "-" only. */
export const PLACE_ID_PATTERN = /^[A-Za-z0-9_-]{1,300}$/;

/** GET /places/hotels/autocomplete */
export class HotelAutocompleteQuery {
  @Transform(trim)
  @IsString()
  @Length(3, 100)
  input: string;

  @IsUUID()
  sessionToken: string;

  @IsOptional()
  @IsString()
  @Matches(LANGUAGE_PATTERN)
  lang?: string;

  /** The trip's destination center (both or neither): only hotels around it are suggested. */
  @ValidateIf((query: HotelAutocompleteQuery) => query.lat !== undefined || query.lng !== undefined)
  @Transform(toNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLatitude()
  lat?: number;

  @ValidateIf((query: HotelAutocompleteQuery) => query.lat !== undefined || query.lng !== undefined)
  @Transform(toNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsLongitude()
  lng?: number;
}

/** Path params of GET /places/hotels/:placeId */
export class HotelDetailsParams {
  @IsString()
  @Matches(PLACE_ID_PATTERN, { message: 'placeId is not a valid place id' })
  placeId: string;
}

/** Query of GET /places/hotels/:placeId */
export class HotelDetailsQuery {
  @IsUUID()
  sessionToken: string;

  @IsOptional()
  @IsString()
  @Matches(LANGUAGE_PATTERN)
  lang?: string;
}
