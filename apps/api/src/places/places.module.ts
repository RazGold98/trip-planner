import { Module } from '@nestjs/common';
import { FakePlacesProvider } from './fake-places.provider';
import { PlacesProvider } from './places.provider';

@Module({
  // Callers inject PlacesProvider; this line decides which implementation they get.
  providers: [{ provide: PlacesProvider, useClass: FakePlacesProvider }],
  exports: [PlacesProvider],
})
export class PlacesModule {}
