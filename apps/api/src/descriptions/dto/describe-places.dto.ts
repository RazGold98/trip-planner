import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, Matches } from 'class-validator';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';

export const MAX_DESCRIPTION_IDS = 40;

/** POST /trips/:id/places/descriptions */
export class DescribePlacesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_DESCRIPTION_IDS)
  @IsString({ each: true })
  @Matches(PLACE_ID_PATTERN, { each: true, message: 'each placeId must be a valid place id' })
  placeIds: string[];
}
