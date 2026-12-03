/**
 * One tiny REAL call to OpenRouter, to check the key and model. Costs a few tokens.
 * Never run from tests.
 *
 *   npm run llm:ping -w @trip-planner/api
 *
 * Reads LLM_PROVIDER, OPENROUTER_API_KEY, OPENROUTER_MODEL, LLM_TIMEOUT_MS and
 * LLM_REASONING_EFFORT from the
 * root .env (loaded by `node --env-file`). Refuses to run unless LLM_PROVIDER=openrouter.
 * Prints the answer, the model, the finish reason and the token usage (with reasoning tokens). Prints nothing about the key.
 */
import { ConfigService } from '@nestjs/config';
import { LlmQuotaService } from '../src/llm/llm-quota.service';
import { LlmService } from '../src/llm/llm.service';
import { OpenRouterProvider } from '../src/llm/openrouter.provider';

async function main(): Promise<void> {
  if (process.env.LLM_PROVIDER?.trim() !== 'openrouter') {
    console.error('LLM_PROVIDER is not "openrouter" in the root .env. Nothing was sent.');
    process.exitCode = 1;
    return;
  }
  if (!process.env.OPENROUTER_API_KEY?.trim() || !process.env.OPENROUTER_MODEL?.trim()) {
    console.error(
      'OPENROUTER_API_KEY or OPENROUTER_MODEL is missing in the root .env. Nothing was sent.',
    );
    process.exitCode = 1;
    return;
  }

  // Only the settings this script needs. Cap 2 = the call and at most one retry.
  const config = new ConfigService({
    LLM_PROVIDER: 'openrouter',
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    OPENROUTER_MODEL: process.env.OPENROUTER_MODEL,
    LLM_TIMEOUT_MS: process.env.LLM_TIMEOUT_MS,
    LLM_REASONING_EFFORT: process.env.LLM_REASONING_EFFORT,
    LLM_MAX_REQUESTS_PER_DAY: '2',
    // Room for a reasoning model's thinking plus the one-word answer.
    LLM_MAX_OUTPUT_TOKENS: '256',
  });
  const quota = new LlmQuotaService(config);
  const llm = new LlmService(new OpenRouterProvider(config, quota), config);

  try {
    const result = await llm.complete({
      system: 'You are a connectivity check.',
      messages: [{ role: 'user', content: 'Answer with the word OK.' }],
      temperature: 0,
    });
    console.log(`answer:  ${result.text.trim()}`);
    console.log(`model:   ${result.model}`);
    console.log(
      `tokens:  prompt ${result.usage.promptTokens ?? '?'}, completion ${result.usage.completionTokens ?? '?'}` +
        ` (reasoning ${result.usage.reasoningTokens ?? '?'})`,
    );
    console.log(`finish:  ${result.finishReason ?? '?'}`);
    console.log(`requests used: ${quota.used}`);
  } catch (err) {
    // Our own exceptions carry no key or upstream body.
    console.error(`LLM call failed: ${(err as Error).message}`);
    process.exitCode = 1;
  }
}

void main();
