import { Transform, type TransformFnParams } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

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
