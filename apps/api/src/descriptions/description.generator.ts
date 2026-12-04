import type { LlmService } from '../llm/llm.service';
import { extractJson } from '../llm/utils/extract-json';
import { DESCRIPTIONS_SYSTEM_PROMPT, descriptionsUserMessage } from './description.prompt';
import { checkDescription, type RejectionReason } from './description.validation';
import { formatDistanceHe, placeNoun } from './template-description';

/** What one place contributes to the prompt (never the address, notes or user data). */
export type DescriptionInput = {
  name: string;
  category: string;
  subcategory?: string;
  distanceMeters: number;
};

export type ItemOutcome =
  | { status: 'accepted'; text: string; raw: string }
  | { status: 'rejected'; reason: RejectionReason | 'MISSING'; detail?: string; raw?: string };

export type BatchOutcome = {
  /** One outcome per input, in input order. */
  items: ItemOutcome[];
  /** Set when the call itself failed (LLM error, quota, timeout, unreadable JSON). */
  failure?: string;
  /** Ids in the answer that we did not ask for (ignored). */
  unknownIds?: string[];
};

/**
 * One LLM call for a batch of places, then the checks on every answer. The model sees
 * short ids ("p1", "p2", ...) instead of Google place ids. Used by DescriptionService
 * and by scripts/description-check.ts. Never throws.
 */
export async function generateDescriptions(
  llm: Pick<LlmService, 'complete'>,
  inputs: readonly DescriptionInput[],
): Promise<BatchOutcome> {
  const missing = (): ItemOutcome => ({ status: 'rejected', reason: 'MISSING' });
  if (inputs.length === 0) return { items: [] };

  const items = inputs.map((input, index) => ({
    id: `p${index + 1}`,
    name: input.name,
    type: placeNoun(input),
    distance: formatDistanceHe(input.distanceMeters),
  }));

  let text: string;
  try {
    const result = await llm.complete({
      system: DESCRIPTIONS_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: descriptionsUserMessage(items) }],
      json: true,
      temperature: 0.2,
      // About 60 tokens per place; the configured LLM_MAX_OUTPUT_TOKENS still caps it.
      maxTokens: 120 + 60 * inputs.length,
    });
    text = result.text;
  } catch (err) {
    const status = (err as { getStatus?: () => number }).getStatus?.();
    return {
      items: inputs.map(missing),
      failure: `${(err as Error)?.name ?? 'Error'}${status ? ` ${status}` : ''}`,
    };
  }

  const parsed = extractJson(text);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === 'object' &&
        Array.isArray((parsed as { descriptions?: unknown }).descriptions)
      ? (parsed as { descriptions: unknown[] }).descriptions
      : null;
  if (!list) return { items: inputs.map(missing), failure: 'invalid JSON' };

  // Answers by id; an id answered twice is rejected (both times).
  const byId = new Map<string, unknown[]>();
  const unknownIds: string[] = [];
  const known = new Set(items.map((item) => item.id));
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const id = (entry as { id?: unknown }).id;
    const description = (entry as { description?: unknown }).description;
    if (typeof id !== 'string' || !known.has(id)) {
      unknownIds.push(String(id));
      continue;
    }
    byId.set(id, [...(byId.get(id) ?? []), description]);
  }

  return {
    items: items.map((item, index): ItemOutcome => {
      const answers = byId.get(item.id);
      if (!answers) return missing();
      const raw = typeof answers[0] === 'string' ? answers[0] : JSON.stringify(answers[0]);
      if (answers.length > 1) return { status: 'rejected', reason: 'DUPLICATE_ID', raw };
      const check = checkDescription(answers[0], inputs[index].distanceMeters);
      if (!check.ok) return { status: 'rejected', reason: check.reason, detail: check.detail, raw };
      return { status: 'accepted', text: answers[0] as string, raw };
    }),
    ...(unknownIds.length > 0 ? { unknownIds } : {}),
  };
}
