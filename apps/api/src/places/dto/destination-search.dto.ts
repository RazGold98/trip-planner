import { Transform, type TransformFnParams } from 'class-transformer';
import { IsString, IsUUID, Length, Matches } from 'class-validator';
import { PLACE_ID_PATTERN } from './hotel-search.dto';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

/** No control characters (line breaks, tabs, NUL...). */
export const NO_CONTROL_CHARS = /^[^\p{Cc}\p{Cf}]*$/u;

/** GET /places/destinations/autocomplete */
export class DestinationAutocompleteQuery {
  @Transform(trim)
  @IsString()
  @Length(2, 80)
  @Matches(NO_CONTROL_CHARS, { message: 'input must be plain text' })
  input: string;

  @IsUUID()
  sessionToken: string;
}

/** Path params of GET /places/destinations/:placeId */
export class DestinationDetailsParams {
  @IsString()
  @Matches(PLACE_ID_PATTERN, { message: 'placeId is not a valid place id' })
  placeId: string;
}

/** Query of GET /places/destinations/:placeId */
export class DestinationDetailsQuery {
  @IsUUID()
  sessionToken: string;
}
