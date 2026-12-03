import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';

/** Most places one request may ask for (the Google provider merges many searches). */
export const MAX_PLACES_LIMIT = 200;

/** Query params for GET /trips/:id/places. Defaults apply when a param is missing. */
export class SearchPlacesQuery {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(20000)
  radiusMeters: number = 3000;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PLACES_LIMIT)
  limit: number = 20;

  /**
   * true: only the extra restaurant-cuisine searches (the web asks when the
   * "מסעדות" chip is first opened). Accepts "true" or "false".
   */
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  cuisines: boolean = false;
}
