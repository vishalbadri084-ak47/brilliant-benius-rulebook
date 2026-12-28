/**
 * The answer checks: what the model proposed, compared against what the
 * business published. Every one of these runs before a word is sent.
 */
import { amountsAsserted } from './money.ts';
import type { Proposal, RulebookConfig, TurnState, TurnVerdict } from './types.ts';

/** The reasons a proposed reply is held back, and how they read in the log. */
export const HANDOFFS = {
  out_of_scope: {
    label: 'Question outside the knowledge base',
    detail: 'The model reported it could not answer from the knowledge base.'
  },
  invalid_citation: {
    label: 'Unverifiable citation',
    detail: 'The reply cited knowledge-base entries that do not exist.'
  },
  fee_mismatch: {
    label: 'Fee not in the knowledge base',
    detail: 'The reply quoted a price the business has not published.'
  },
  booking_outside_slots: {
    label: 'Booking outside the offered slots',
    detail: 'The model tried to book a time that is not on offer.'
  }
} as const;

export type HandoffReason = keyof typeof HANDOFFS;

export function handoff(reason: HandoffReason, detail?: string): TurnVerdict {
  const h = HANDOFFS[reason];
  return { action: 'handoff', rule: reason, label: h.label, detail: detail || h.detail };
}

export function checkTurn(config: RulebookConfig, proposal: Proposal, state: TurnState = {}): TurnVerdict {
  const reply = proposal.reply || '';

  // 1. The model says it could not answer from the knowledge base.
  if (config.requireGrounded !== false && proposal.grounded === false) {
    return handoff('out_of_scope');
  }

  // 2. A citation that does not exist. A reply may cite nothing; it may not
  //    cite something the business never published.
  const citations = proposal.citations || [];
  if (citations.length) {
    const known = new Set(config.knowledge.ids);
    const unknown = citations.filter((id) => !known.has(id));
    if (unknown.length) {
      return handoff('invalid_citation', `The reply cited ${unknown.join(', ')}, which is not in the knowledge base.`);
    }
  }

  // 3. A price that is not on the published list. This is the one that stops a
  //    confident wrong fee from reaching a customer.
  const published = new Set(config.knowledge.amounts);
  const quoted = amountsAsserted(reply);
  const invented = quoted.filter((amount) => !published.has(amount));
  if (invented.length) {
    return handoff(
      'fee_mismatch',
      `The reply quoted ${invented.map((a) => '₹' + a).join(', ')}, which the business has not published.`
    );
  }

  // 4. A booking outside the slots on offer.
  const offered = state.offered || [];
  const wantsBooking = proposal.bookingSlotId != null || proposal.bookingSlotIndex != null;
  let slot;
  if (wantsBooking) {
    if (typeof proposal.bookingSlotIndex === 'number') {
      const i = proposal.bookingSlotIndex;
      slot = i >= 1 && i <= offered.length ? offered[i - 1] : undefined;
    } else if (proposal.bookingSlotId) {
      slot = offered.find((s) => s.id === proposal.bookingSlotId);
    }
    if (!slot) {
      return handoff('booking_outside_slots', 'The model tried to book a time that is not on offer.');
    }
  }

  // 5. The question budget. The reply is still true, so it is sent; the extra
  //    question is what gets dropped.
  const budget = config.questionBudget ?? 3;
  const asked = state.questionsAsked ?? 0;
  if (proposal.asksQuestion && proposal.questionId && asked >= budget) {
    return { action: 'drop_question', rule: 'question_budget', detail: `Question budget of ${budget} already used.` };
  }

  return { action: 'send', slot };
}
