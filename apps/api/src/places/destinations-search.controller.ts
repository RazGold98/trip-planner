import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OnlyThrottle } from '../common/guards/only-throttle';
import { UserThrottlerGuard } from '../common/guards/user-throttler.guard';
import type { DestinationSuggestion } from './destination-search.source';
import { type CanonicalDestination, DestinationSearchService } from './destination-search.service';
import {
  DestinationAutocompleteQuery,
  DestinationDetailsParams,
  DestinationDetailsQuery,
} from './dto/destination-search.dto';

/**
 * The trip form's destination search (cities only, Hebrew). Under /places so it cannot
 * clash with /trips/:id. Per user: 40 requests a minute; per server:
 * GOOGLE_AUTOCOMPLETE_MAX_REQUESTS_PER_DAY and the shared Google cap (503).
 */
@Controller('places/destinations')
// JwtAuthGuard first, so the rate limit counts per user.
@UseGuards(JwtAuthGuard, UserThrottlerGuard)
@OnlyThrottle('destinationSearch')
export class DestinationsSearchController {
  constructor(private readonly destinations: DestinationSearchService) {}

  /** Must stay ABOVE @Get(':placeId'). */
  @Get('autocomplete')
  autocomplete(@Query() query: DestinationAutocompleteQuery): Promise<DestinationSuggestion[]> {
    return this.destinations.autocomplete(query.input, query.sessionToken);
  }

  @Get(':placeId')
  details(
    @Param() params: DestinationDetailsParams,
    @Query() query: DestinationDetailsQuery,
  ): Promise<CanonicalDestination> {
    return this.destinations.resolve(params.placeId, query.sessionToken);
  }
}
