import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DescriptionModule } from '../descriptions/description.module';
import { LlmModule } from '../llm/llm.module';
import { PlacesModule } from '../places/places.module';
import { ScheduleModule } from '../schedule/schedule.module';
import { TripsModule } from '../trips/trips.module';
import { AgentData, ServiceAgentData } from './agent-data';
import {
  AgentMemoryStore,
  MongoAgentMemoryStore,
  TelegramAgentMemory,
  TelegramAgentMemorySchema,
} from './agent-memory';
import { AgentTools } from './agent-tools';
import {
  AgentUsageStore,
  LlmBotQuotaService,
  MongoAgentUsageStore,
  TelegramAgentUsage,
  TelegramAgentUsageSchema,
} from './agent-usage';
import { TelegramAgentService } from './telegram-agent.service';

/** The Telegram AI agent (read-only tools). Used by the bot for free-text questions. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TelegramAgentMemory.name, schema: TelegramAgentMemorySchema },
      { name: TelegramAgentUsage.name, schema: TelegramAgentUsageSchema },
    ]),
    LlmModule,
    TripsModule,
    ScheduleModule,
    PlacesModule,
    DescriptionModule,
  ],
  providers: [
    { provide: AgentData, useClass: ServiceAgentData },
    { provide: AgentMemoryStore, useClass: MongoAgentMemoryStore },
    { provide: AgentUsageStore, useClass: MongoAgentUsageStore },
    AgentTools,
    LlmBotQuotaService,
    TelegramAgentService,
  ],
  exports: [TelegramAgentService],
})
export class TelegramAgentModule {}
