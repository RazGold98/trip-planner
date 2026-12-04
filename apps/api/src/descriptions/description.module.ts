import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { DescriptionService } from './description.service';
import { TripPlacesMemory } from './trip-places.memory';

/** Short place descriptions (template + checked LLM wording). Used by TripsController. */
@Module({
  imports: [LlmModule],
  providers: [DescriptionService, TripPlacesMemory],
  exports: [DescriptionService, TripPlacesMemory],
})
export class DescriptionModule {}
