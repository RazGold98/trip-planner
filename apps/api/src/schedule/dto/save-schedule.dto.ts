import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';
import {
  BLOCK_TYPES,
  type BlockType,
  SCHEDULE_ITEM_KINDS,
  type ScheduleItemKind,
} from '../schedule.schema';

export const MAX_SCHEDULE_ITEMS = 60;
export const MAX_ITEMS_PER_DAY = 15;
export const MAX_NOTE_LENGTH = 200;
export const MAX_BLOCK_TITLE_LENGTH = 40;
export const MAX_RESOLVE_IDS = 10;
/** "HH:mm", 00:00 to 23:59. */
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ScheduleItemDto {
  @IsOptional()
  @IsUUID()
  itemId?: string;

  /** Missing = 'place' (as before blocks existed). */
  @IsOptional()
  @IsIn(SCHEDULE_ITEM_KINDS, { message: "kind must be 'place' or 'block'" })
  kind?: ScheduleItemKind;

  /** Required for a place; not allowed for a block (checked in the service). */
  @IsOptional()
  @IsString()
  @Matches(PLACE_ID_PATTERN, { message: 'placeId must be a valid place id' })
  placeId?: string;

  /** Required for a block. */
  @IsOptional()
  @IsIn(BLOCK_TYPES, { message: `blockType must be one of ${BLOCK_TYPES.join(', ')}` })
  blockType?: BlockType;

  /** CUSTOM blocks only (at most 40 characters after cleaning; checked in the service). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsInt()
  @Min(0)
  @Max(365)
  dayIndex: number;

  @IsInt()
  @Min(0)
  @Max(1000)
  order: number;

  @IsOptional()
  @IsString()
  @Matches(TIME_PATTERN, { message: 'time must be HH:mm' })
  time?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_NOTE_LENGTH)
  note?: string;
}

/** PUT /trips/:id/schedule: the full list, with the version it was based on. */
export class SaveScheduleDto {
  @IsInt()
  @Min(0)
  version: number;

  @IsArray()
  @ArrayMaxSize(MAX_SCHEDULE_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleItemDto)
  items: ScheduleItemDto[];
}

/** POST /trips/:id/places/resolve */
export class ResolvePlacesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_RESOLVE_IDS)
  @IsString({ each: true })
  @Matches(PLACE_ID_PATTERN, { each: true, message: 'each placeId must be a valid place id' })
  placeIds: string[];
}
