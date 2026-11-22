import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

/**
 * Rejects route params that are not a 24-char hex MongoDB ObjectId (400).
 * Stricter than mongoose's Types.ObjectId.isValid, which also accepts any
 * 12-character string. Returns the id unchanged, as a string.
 */
@Injectable()
export class ParseObjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !OBJECT_ID_PATTERN.test(value)) {
      throw new BadRequestException('Invalid id');
    }
    return value;
  }
}
