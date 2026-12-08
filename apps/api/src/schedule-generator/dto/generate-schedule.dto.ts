import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';
import { MAX_SCHEDULE_ITEMS } from '../../schedule/dto/save-schedule.dto';

/** Seeds are 0 to 2^31 - 1. */
export const MAX_SEED = 2 ** 31 - 1;

/** POST /trips/:id/schedule/generate */
export class GenerateScheduleDto {
  /** Same seed and same bank = the same schedule. Missing = a random one. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_SEED)
  seed?: number;

  /** The current schedule's places: a re-roll avoids them (soft). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_SCHEDULE_ITEMS)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(PLACE_ID_PATTERN, { each: true, message: 'each placeId must be a valid place id' })
  excludePlaceIds?: string[];
}
