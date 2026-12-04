import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { PLACE_ID_PATTERN } from '../../places/dto/hotel-search.dto';

/** A Google place id route parameter: letters, digits, "_" and "-" only (400 otherwise). */
@Injectable()
export class ParsePlaceIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !PLACE_ID_PATTERN.test(value)) {
      throw new BadRequestException('placeId is not a valid place id');
    }
    return value;
  }
}
