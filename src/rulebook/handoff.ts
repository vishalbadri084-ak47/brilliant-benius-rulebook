/**
 * Topics that must reach a person, matched on the raw message before the model
 * is called. Hard-coded on purpose: the model never decides whether something is
 * handed off. If a rule matches, automation stops in that conversation.
 *
 * These defaults are written for an Indian coaching institute, in the four
 * languages its parents actually type. Replace them for your own business with
 * `handoffRules` in the config; the shape is what matters, not the words.
 */
import type { HandoffRule } from './types.ts';

export const DEFAULT_HANDOFF_RULES: HandoffRule[] = [
  {
    id: 'fee_concession',
    label: 'Fee concession or negotiation',
    detail: 'Asks for a discount, concession or a lower fee.',
    re: /(discount|concession|reduce (the |it |my )?fee|reduce (it|the amount)|fee .{0,30}(reduce|less|low|high|costly)|too (high|costly|expensive)|can ?not afford|afford|negotiat|kam (kar|karo|kijiye|karna)|thoda kam|fee kam|ఫీజు తగ్గ|రాయితీ|భారంగా|छूट|कम कर|फीस कम|महंगा)/iu
  },
  {
    id: 'refund',
    label: 'Refund or cancellation of admission',
    detail: 'Asks for a refund or to cancel an admission.',
    re: /(refund|money back|return (the |my )?fee|fee return|cancel (my|the|our) admission|డబ్బులు తిరిగి|వాపసు|रिफंड|पैसे वापस)/iu
  },
  {
    id: 'scholarship',
    label: 'Scholarship or free seat',
    detail: 'Asks about a scholarship, fee waiver or free seat.',
    re: /(scholarship|free seat|free admission|fee waiver|ఉచిత సీటు|స్కాలర్‌షిప్|छात्रवृत्ति|मुफ्त सीट)/iu
  },
  {
    id: 'seat_commitment',
    label: 'Admission or seat commitment',
    detail: 'Asks the agent to confirm, block or guarantee a seat.',
    re: /(confirm (my|the|our) seat|block (a |the )?seat|reserve (a |the )?seat|guarantee .{0,24}(seat|admission)|seat (confirm|block)|సీటు కన్ఫర్మ్|सीट कन्फर्म|सीट पक्की)/iu
  },
  {
    id: 'complaint',
    label: 'Complaint or missed callback',
    detail: 'Complains about the business, a missed callback or an unanswered message.',
    re: /(complaint|complain|worst|pathetic|useless|fraud|scam|cheat|nobody (replied|responded|answered)|no ?(one|body) (replied|responded)|not received any (reply|call)|missed (my )?call|unprofessional|మోసం|ఫిర్యాదు|शिकायत|धोखा)/iu
  },
  {
    id: 'human_requested',
    label: 'Asked for a person',
    detail: 'Asks to speak to a person, the counsellor, the manager or the owner.',
    re: /(talk to (a |the )?(person|human|someone|somebody|sir|madam|counsellor|counselor|manager|owner)|speak to (a |the )?(person|someone|counsellor|counselor|manager|owner)|connect me (to|with)|manager|owner)/iu
  }
];

export interface HandoffHit {
  rule: string;
  label: string;
  detail: string;
  matched: string;
}

/** First matching rule wins. Returns null when nothing matches. */
export function matchHandoff(text: string, rules: HandoffRule[] = DEFAULT_HANDOFF_RULES): HandoffHit | null {
  for (const rule of rules) {
    // A caller's rule may be written with /g or /y, and those keep lastIndex
    // between calls: the second message through the same rule would start
    // halfway down the string and miss. Reset before every match.
    rule.re.lastIndex = 0;
    const m = rule.re.exec(text);
    if (m) return { rule: rule.id, label: rule.label, detail: rule.detail, matched: m[0] };
  }
  return null;
}
