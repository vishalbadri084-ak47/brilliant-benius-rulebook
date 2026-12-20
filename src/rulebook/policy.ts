/**
 * The layer, assembled. Two methods, no I/O, no dependencies.
 */
import { checkTurn } from './checks.ts';
import { DEFAULT_HANDOFF_RULES, matchHandoff } from './handoff.ts';
import type { InboundVerdict, Proposal, Rulebook, RulebookConfig, TurnState, TurnVerdict } from './types.ts';

export function createRulebook(config: RulebookConfig): Rulebook {
  const rules = config.handoffRules ?? DEFAULT_HANDOFF_RULES;
  return {
    checkInbound(text: string): InboundVerdict {
      const hit = matchHandoff(text, rules);
      if (!hit) return { action: 'continue' };
      return { action: 'handoff', rule: hit.rule, label: hit.label, detail: hit.detail, matched: hit.matched };
    },
    checkTurn(proposal: Proposal, state: TurnState = {}): TurnVerdict {
      return checkTurn(config, proposal, state);
    }
  };
}
