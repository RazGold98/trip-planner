import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { DestinationImageCache, DestinationImageCacheSchema } from './destination-image.schema';
import { DestinationImageSource, NoDestinationImageSource } from './destination-image.types';
import { readDestinationImagesConfig } from './destination-images.config';
import { DestinationImagesService } from './destination-images.service';
import { DestinationsController } from './destinations.controller';
import { WikimediaImageSource } from './wikimedia-image.source';
import { WikimediaClient } from './wikimedia.client';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DestinationImageCache.name, schema: DestinationImageCacheSchema },
    ]),
  ],
  controllers: [DestinationsController],
  providers: [
    // DESTINATION_IMAGES (default off) decides where photos come from.
    {
      provide: DestinationImageSource,
      inject: [ConfigService],
      useFactory: (config: ConfigService): DestinationImageSource => {
        const settings = readDestinationImagesConfig(config);
        return settings.provider === 'wikimedia'
          ? new WikimediaImageSource(new WikimediaClient(settings.contact))
          : new NoDestinationImageSource();
      },
    },
    DestinationImagesService,
  ],
})
export class DestinationsModule {}
