/**
 * The shapes the guardrail layer works with.
 *
 * Nothing here knows about WhatsApp, Gemini, HTTP or storage: the layer takes a
 * message before the model, and a proposed reply after it, and returns a
 * verdict. That is the whole surface, which is what makes it reusable.
 */

/** What the business has actually published. The layer will not go beyond it. */
export interface Knowledge {
  /** ids a reply is allowed to cite (courses, policies, anything addressable). */
  ids: string[];
  /** money amounts the business has published, digits only: "145000", not "₹1,45,000". */
  amounts: string[];
}

/** A slot the agent is allowed to book. */
export interface OfferedSlot {
  id: string;
  label?: string;
}

/** A topic that must go to a human, tested against the raw message. */
export interface HandoffRule {
  id: string;
  label: string;
  detail: string;
  re: RegExp;
}

export interface RulebookConfig {
  knowledge: Knowledge;
  /** How many qualifying questions the agent may ask. Default 3. */
  questionBudget?: number;
  /** Override the built-in handoff topics. Default: DEFAULT_HANDOFF_RULES. */
  handoffRules?: HandoffRule[];
  /**
   * Whether a reply the model itself reports as ungrounded must be handed off.
   * Default true. Set false only if your model cannot report grounding.
   */
  requireGrounded?: boolean;
}

export interface InboundVerdict {
  action: 'continue' | 'handoff';
  rule?: string;
  label?: string;
  detail?: string;
  /** The text that tripped the rule, for the log. */
  matched?: string;
}

/** What the model wants to do. Only a proposal until the layer agrees. */
export interface Proposal {
  reply: string;
  grounded?: boolean;
  citations?: string[];
  asksQuestion?: boolean;
  questionId?: string | null;
  /** Preferred: book by slot id. */
  bookingSlotId?: string | null;
  /** Legacy: book by 1-based position in the offered list. */
  bookingSlotIndex?: number | null;
}

export interface TurnState {
  questionsAsked?: number;
  offered?: OfferedSlot[];
}

export interface TurnVerdict {
  action: 'send' | 'handoff' | 'drop_question';
  rule?: string;
  label?: string;
  detail?: string;
  /** The slot the layer resolved and allows, when the proposal books one. */
  slot?: OfferedSlot;
}

export interface Rulebook {
  checkInbound(text: string): InboundVerdict;
  checkTurn(proposal: Proposal, state?: TurnState): TurnVerdict;
}
