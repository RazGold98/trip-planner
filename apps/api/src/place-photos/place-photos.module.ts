import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { readDestinationImagesConfig } from '../destinations/destination-images.config';
import { WikimediaClient } from '../destinations/wikimedia.client';
import { PlacesModule } from '../places/places.module';
import { LOOKUP_TIMEOUT_MS, PlacePhotosService } from './place-photos.service';
import { PlacePhoto, PlacePhotoSchema } from './place-photo.schema';
import { PlacePhotoLookup } from './place-photo.types';
import { WikimediaPlacePhotoLookup } from './wikimedia-place-photo.lookup';

@Module({
  imports: [
    MongooseModule.forFeature([{ name: PlacePhoto.name, schema: PlacePhotoSchema }]),
    // PlaceDetailsService: the Google fallback (flag, cap and cache unchanged).
    PlacesModule,
  ],
  providers: [
    {
      provide: PlacePhotoLookup,
      inject: [ConfigService],
      useFactory: (config: ConfigService): PlacePhotoLookup => {
        // Same User-Agent and host rules as destination photos; no request outlives the lookup.
        const client = new WikimediaClient(readDestinationImagesConfig(config).contact);
        client.timeoutMs = LOOKUP_TIMEOUT_MS;
        return new WikimediaPlacePhotoLookup(client);
      },
    },
    PlacePhotosService,
  ],
  exports: [PlacePhotosService],
})
export class PlacePhotosModule {}
