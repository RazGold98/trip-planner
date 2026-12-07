import { Injectable, Logger } from '@nestjs/common';
import { appliedText, PROPOSAL_TEXTS } from '../telegram/telegram-texts';
import { AgentData } from './agent-data';
import { AgentMemoryStore, mergePlaceIds } from './agent-memory';
import { describeChange } from './proposal-describe';
import { applyChange, type Proposal, ProposalStore } from './proposals';

export type ProposalOutcome =
  'applied' | 'cancelled' | 'stale' | 'changed' | 'outsideTrip' | 'failed';

/**
 * The "אשר ✓" / "בטל" buttons of a proposal. No LLM call. Approve: atomically pending ->
 * applying (a double or concurrent tap applies once), ownership checked again, the
 * schedule version must still be the one the proposal was built on, and the change is
 * saved through the schedule service (its own version check). Never throws.
 */
@Injectable()
export class ProposalService {
  private readonly logger = new Logger('AgentProposals');

  constructor(
    private readonly store: ProposalStore,
    private readonly data: AgentData,
    private readonly memory: AgentMemoryStore,
  ) {}

  async answer(
    chatId: number,
    userId: string,
    proposalId: string,
    answer: 'ok' | 'no',
  ): Promise<{ outcome: ProposalOutcome; text: string }> {
    try {
      return answer === 'ok'
        ? await this.approve(chatId, userId, proposalId)
        : await this.cancel(chatId, userId, proposalId);
    } catch (err) {
      // Before the claim (nothing changed) or a failure while marking: a calm answer.
      this.logger.warn(`proposal answer failed (${(err as Error)?.name ?? 'Error'})`);
      return { outcome: 'failed', text: PROPOSAL_TEXTS.failed };
    }
  }

  /** The preview message of a proposal, so its buttons can be removed when it is replaced. */
  async attachMessage(proposalId: string, messageId: number): Promise<void> {
    try {
      await this.store.setMessageId(proposalId, messageId);
    } catch (err) {
      this.logger.warn(`proposal message id not saved (${(err as Error)?.name ?? 'Error'})`);
    }
  }

  private async cancel(chatId: number, userId: string, proposalId: string) {
    const proposal = await this.store.claim(proposalId, chatId, userId, 'cancelled');
    if (!proposal) return { outcome: 'stale' as const, text: PROPOSAL_TEXTS.stale };
    await this.remember(proposal, '(ההצעה לשינוי בוטלה, הלוז לא השתנה)');
    this.logger.log(`proposal cancelled (${proposal.operation})`);
    return { outcome: 'cancelled' as const, text: PROPOSAL_TEXTS.cancelled };
  }

  private async approve(chatId: number, userId: string, proposalId: string) {
    // Same chat and user, still pending, not older than 15 minutes: only one tap gets it.
    const proposal = await this.store.claim(proposalId, chatId, userId, 'applying');
    if (!proposal) {
      // "applying" for over 30 seconds: the process stopped mid-way. Expire it now.
      if (await this.store.expireIfStuck(proposalId, chatId, userId)) {
        this.logger.warn('proposal was stuck in applying: expired');
      }
      return { outcome: 'stale' as const, text: PROPOSAL_TEXTS.stale };
    }
    try {
      return await this.apply(proposal, userId);
    } catch (err) {
      // A database or network error: never left in "applying".
      this.logger.warn(`proposal apply failed (${(err as Error)?.name ?? 'Error'})`);
      await this.store.setStatus(proposal.proposalId, 'failed').catch(() => undefined);
      return { outcome: 'failed' as const, text: PROPOSAL_TEXTS.failed };
    }
  }

  /** The claimed proposal ("applying"): checks again, saves, and sets its final status. */
  private async apply(proposal: Proposal, userId: string) {
    const finish = async (outcome: Exclude<ProposalOutcome, 'applied' | 'cancelled'>) => {
      await this.store.setStatus(proposal.proposalId, outcome === 'failed' ? 'failed' : 'expired');
      this.logger.log(`proposal not applied (${outcome})`);
      return { outcome, text: PROPOSAL_TEXTS[outcome] };
    };

    const trip = await this.data.trip(userId, proposal.tripId);
    if (!trip) return finish('stale');
    const { version, items, outsideTrip } = await this.data.snapshot(trip);
    if (version !== proposal.baseScheduleVersion) return finish('changed');
    // Items after the trip's last day would be dropped by the save.
    if (outsideTrip > 0) return finish('outsideTrip');
    const next = applyChange(items, proposal, trip.dayCount);
    if (!next.ok) return finish('changed');
    const described = await describeChange(this.data, trip, proposal, items);

    const saved = await this.data.saveSchedule(
      userId,
      proposal.tripId,
      proposal.baseScheduleVersion,
      next.items,
    );
    if (saved === 'conflict') return finish('changed');
    if (saved === 'trip_not_available') return finish('stale');
    if (saved === 'invalid') return finish('failed');

    await this.store.setStatus(proposal.proposalId, 'applied');
    await this.remember(proposal, appliedMemoryLine(proposal), placeIdOf(proposal, items));
    this.logger.log(`proposal applied (${proposal.operation})`);
    return {
      outcome: 'applied' as const,
      text: described ? appliedText(described.description) : 'עודכן ✓',
    };
  }

  /** One short line in the conversation memory (ids only), so follow-ups know. */
  private async remember(proposal: Proposal, line: string, placeId?: string): Promise<void> {
    try {
      const { placeIds } = await this.memory.load(
        proposal.chatId,
        proposal.userId,
        proposal.tripId,
      );
      await this.memory.append(
        proposal.chatId,
        proposal.userId,
        proposal.tripId,
        [{ role: 'assistant', text: line }],
        mergePlaceIds(placeId ? [placeId] : [], placeIds),
      );
    } catch (err) {
      this.logger.warn(`proposal memory not updated (${(err as Error)?.name ?? 'Error'})`);
    }
  }
}

function placeIdOf(
  proposal: Proposal,
  items: readonly { itemId?: string; placeId?: string }[],
): string | undefined {
  return proposal.operation === 'add'
    ? proposal.payload.placeId
    : items.find((item) => item.itemId === proposal.payload.itemId)?.placeId;
}

/** "(עדכון שאושר: נוסף המקום fx-pizza ליום 1 בשעה 20:00)": ids and numbers only. */
export function appliedMemoryLine(proposal: Proposal): string {
  switch (proposal.operation) {
    case 'add': {
      const { placeId, dayIndex, time } = proposal.payload;
      return `(עדכון שאושר: נוסף המקום ${placeId} ליום ${dayIndex + 1}${time ? ` בשעה ${time}` : ''})`;
    }
    case 'move': {
      const { itemId, toDayIndex, time } = proposal.payload;
      return `(עדכון שאושר: הפריט ${itemId} הועבר ליום ${toDayIndex + 1}${time ? ` בשעה ${time}` : ''})`;
    }
    case 'remove':
      return `(עדכון שאושר: הפריט ${proposal.payload.itemId} הוסר מהלוז)`;
  }
}
