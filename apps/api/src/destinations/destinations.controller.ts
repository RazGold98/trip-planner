import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { OnlyThrottle } from '../common/guards/only-throttle';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import type { DestinationImage } from './destination-image.types';
import { DestinationImagesService } from './destination-images.service';
import { DestinationImageQuery } from './dto/destination-image.query';

/** A free photo of the trip's destination for the trip page (Wikimedia Commons). */
@Controller('destinations')
// JwtAuthGuard first, so the rate limit can count per user (30 per minute).
@UseGuards(JwtAuthGuard, UserThrottlerGuard)
@OnlyThrottle('destinations')
export class DestinationsController {
  constructor(private readonly images: DestinationImagesService) {}

  @Get('image')
  image(
    @Query() query: DestinationImageQuery,
    @CurrentUser() user: AuthUser,
  ): Promise<DestinationImage> {
    return this.images.getImage({ ...query }, user.id);
  }
}
