import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';
import { MAX_PHOTOS } from '../../places/place-details.service';

/** A photo index route parameter: a whole number from 0 to 3 (400 otherwise). */
@Injectable()
export class ParsePhotoIndexPipe implements PipeTransform<string | number, number> {
  // The global ValidationPipe (transform: true) may already have made it a number.
  transform(value: string | number): number {
    const text = String(value);
    if (!/^\d$/.test(text) || Number(text) >= MAX_PHOTOS) {
      throw new BadRequestException(`index must be a whole number from 0 to ${MAX_PHOTOS - 1}`);
    }
    return Number(text);
  }
}
