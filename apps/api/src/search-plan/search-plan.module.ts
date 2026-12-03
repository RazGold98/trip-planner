import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { LlmModule } from '../llm/llm.module';
import { PlacesModule } from '../places/places.module';
import { PersonalizedPlacesService } from './personalized-places.service';
import { SearchPlan, SearchPlanSchema } from './search-plan.schema';
import { SearchPlanService } from './search-plan.service';

/** LLM search plans per trip and the places search that uses them. No endpoints of its own. */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: SearchPlan.name, schema: SearchPlanSchema }]),
    LlmModule,
    PlacesModule,
  ],
  providers: [SearchPlanService, PersonalizedPlacesService],
  exports: [SearchPlanService, PersonalizedPlacesService],
})
export class SearchPlanModule {}
