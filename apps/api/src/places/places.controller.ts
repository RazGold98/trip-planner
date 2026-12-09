import { Controller, Get, NotFoundException, Param, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import {
  HotelAutocompleteQuery,
  HotelDetailsParams,
  HotelDetailsQuery,
} from './dto/hotel-search.dto';
import {
  HotelAutocompleteService,
  type HotelDetails,
  type HotelSuggestion,
} from './hotel-autocomplete.service';

/** Hotel search for the trip form. Lives under /places, so it cannot clash with /trips/:id. */
@Controller('places/hotels')
@UseGuards(JwtAuthGuard)
export class PlacesController {
  constructor(private readonly hotels: HotelAutocompleteService) {}

  /** Must stay ABOVE @Get(':placeId'). */
  @Get('autocomplete')
  autocomplete(@Query() query: HotelAutocompleteQuery): Promise<HotelSuggestion[]> {
    const near =
      query.lat !== undefined && query.lng !== undefined
        ? { lat: query.lat, lng: query.lng }
        : undefined;
    return this.hotels.autocompleteHotels(query.input, query.sessionToken, query.lang, near);
  }

  @Get(':placeId')
  async details(
    @Param() params: HotelDetailsParams,
    @Query() query: HotelDetailsQuery,
  ): Promise<HotelDetails> {
    const details = await this.hotels.getHotelDetails(
      params.placeId,
      query.sessionToken,
      query.lang,
    );
    if (!details) {
      throw new NotFoundException('Hotel not found');
    }
    return details;
  }
}
