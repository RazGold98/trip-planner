import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FakeLlmProvider } from './fake-llm.provider';
import { LlmQuotaService } from './llm-quota.service';
import { readLlmConfig } from './llm.config';
import { LlmProvider } from './llm.provider';
import { LlmService } from './llm.service';
import { OpenRouterProvider } from './openrouter.provider';

/** LLM access for other modules (no HTTP endpoints). Inject LlmService. */
@Module({
  providers: [
    LlmQuotaService,
    // LLM_PROVIDER (default 'fake') decides which provider LlmService gets.
    {
      provide: LlmProvider,
      inject: [ConfigService, LlmQuotaService],
      useFactory: (config: ConfigService, quota: LlmQuotaService): LlmProvider =>
        readLlmConfig(config).provider === 'openrouter'
          ? new OpenRouterProvider(config, quota)
          : new FakeLlmProvider(),
    },
    LlmService,
  ],
  exports: [LlmService],
})
export class LlmModule {}
