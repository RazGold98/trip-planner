import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';

/** GET /trips/:id/places/search?q=: 2 to 80 characters after trimming, no control characters. */
export class PlaceSearchQuery {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 80)
  // eslint-disable-next-line no-control-regex
  @Matches(/^[^\u0000-\u001f\u007f]*$/, { message: 'q must not contain control characters' })
  q: string;
}

/** POST /trips/:id/custom-places */
export class AddCustomPlaceDto {
  @IsString()
  @Matches(PLACE_ID_PATTERN, { message: 'placeId must be a valid place id' })
  placeId: string;
}
