/**
 * Money extraction. Two jobs:
 *
 *  - amountsIn: every currency-marked amount, for building a knowledge base.
 *  - amountsAsserted: every amount a reply is *asserting*, which is what the
 *    fee check compares against the published list. Currency-marked amounts
 *    always count. A bare number counts only inside a sentence that talks about
 *    fees, and never when it carries a unit (60 percent, 30 mock tests).
 */

const MARKED = String.raw`(?:₹|Rs\.?|INR)\s?([\d][\d,]*)`;
const BARE = String.raw`(\d[\d,]{2,})(?![,\d])(?!\s*(?:%|percent|days?|weeks?|months?|years?|students?|tests?|minutes?|hours?|seats?|am|pm|per|th))\b`;

function scan(text: string, source: string): string[] {
  const out: string[] = [];
  const re = new RegExp(source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push(m[1].replace(/,/g, ''));
  return out;
}

/** Every currency-marked amount in a string, normalised to plain digits. */
export function amountsIn(text: string): string[] {
  return scan(text, MARKED);
}

/** Every amount a reply is asserting, as plain digits, de-duplicated. */
export function amountsAsserted(text: string): string[] {
  const out = scan(text, MARKED);
  for (const sentence of text.split(/[.!?\n]/)) {
    if (!/\bfees?\b/i.test(sentence)) continue;
    out.push(...scan(sentence, BARE));
  }
  return Array.from(new Set(out));
}
