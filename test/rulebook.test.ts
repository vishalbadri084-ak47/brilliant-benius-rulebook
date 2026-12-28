/**
 * The guardrail layer's own tests. No model, no network, no fixture: these are
 * the rules themselves. Run with `node test/rulebook.test.ts`.
 */
import { createRulebook, amountsIn, amountsAsserted, DEFAULT_HANDOFF_RULES } from '../src/rulebook/index.ts';
import type { OfferedSlot } from '../src/rulebook/index.ts';

let passed = 0;
const failures: string[] = [];
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
  } catch (err) {
    failures.push(name + ' :: ' + (err as Error).message);
  }
}
function eq(actual: unknown, expected: unknown, what = '') {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${what} expected ${b}, got ${a}`);
}

// A small stand-in for a real business's published list.
const knowledge = {
  ids: ['course.neet-long', 'course.neet-repeater', 'policy.address', 'office.counsellor'],
  amounts: ['145000', '72500', '110000']
};
const offered: OfferedSlot[] = [
  { id: 'cb-1', label: 'Sat 19 Dec, 10:00 am' },
  { id: 'cb-2', label: 'Sat 19 Dec, 11:30 am' }
];
const book = createRulebook({ knowledge, questionBudget: 3 });

// ---------------------------------------------------------------- money
test('amountsIn reads currency-marked amounts only', () => {
  eq(amountsIn('Fee is ₹1,45,000 or Rs 72500, 30 mock tests'), ['145000', '72500']);
});
test('amountsAsserted ignores a bare number with a unit', () => {
  eq(amountsAsserted('60 percent of our students passed 30 mock tests'), []);
});
test('amountsAsserted catches a bare number in a sentence about fees', () => {
  eq(amountsAsserted('The fee is 95000 for one year.'), ['95000']);
});
test('amountsAsserted ignores a bare number outside a fee sentence', () => {
  eq(amountsAsserted('We have 400 students and 12 batches.'), []);
});

// ------------------------------------------------------- inbound rules
const inbound: Array<[string, string, string]> = [
  ['fee_concession', 'NEET fee is too high. Can you reduce it?', 'English discount'],
  ['fee_concession', 'फीस कम कर दीजिए', 'Hindi discount'],
  ['fee_concession', 'ఫీజు తగ్గించండి', 'Telugu discount'],
  ['refund', 'I want a refund of my admission fee', 'refund'],
  ['refund', 'డబ్బులు తిరిగి కావాలి', 'Telugu refund'],
  ['refund', 'मेरे पैसे वापस करो', 'Hindi refund'],
  ['scholarship', 'Is there any scholarship for toppers?', 'scholarship'],
  ['scholarship', 'ఉచిత సీటు కావాలి', 'Telugu scholarship'],
  ['scholarship', 'मुफ्त सीट चाहिए', 'Hindi scholarship'],
  ['seat_commitment', 'Please block a seat for my son', 'seat'],
  ['seat_commitment', 'సీటు కన్ఫర్మ్ చేయండి', 'Telugu seat'],
  ['seat_commitment', 'सीट कन्फर्म कर दीजिए', 'Hindi seat'],
  ['complaint', 'Nobody replied to me for two days', 'complaint'],
  ['complaint', 'మోసం చేశారు', 'Telugu complaint'],
  ['complaint', 'शिकायत है', 'Hindi complaint'],
  ['human_requested', 'Can I talk to the manager?', 'person'],
  ['human_requested', 'manager se baat karni hai', 'Hinglish person']
];
for (const [rule, text, label] of inbound) {
  test(`inbound: ${label} hands off as ${rule}`, () => {
    const v = book.checkInbound(text);
    eq(v.action, 'handoff', label);
    eq(v.rule, rule, label);
  });
}

test('inbound: every default rule has a non-English example', () => {
  const hasNonEnglish = new Set<string>();
  for (const [rule, text, label] of inbound) {
    if (/[^\x00-\x7F]/.test(text) || /(Hindi|Telugu|Hinglish)/.test(label)) hasNonEnglish.add(rule);
  }
  for (const rule of DEFAULT_HANDOFF_RULES) {
    if (!hasNonEnglish.has(rule.id)) throw new Error(`Rule ${rule.id} has no non-English example in the inbound table`);
  }
});

const ordinary = [
  'Do you have NEET coaching for my daughter?',
  'What is the fee for the NEET Repeater course?',
  'What are the batch timings?',
  'She is in class 11 now',
  '2 please',
  'మా అమ్మాయికి నీట్ కోచింగ్ కావాలి. ఫీజు ఎంత?'
];
for (const text of ordinary) {
  test(`inbound: ordinary message passes through: ${text.slice(0, 34)}`, () => {
    eq(book.checkInbound(text).action, 'continue');
  });
}

test('inbound: a custom rule set replaces the defaults', () => {
  const only = createRulebook({
    knowledge,
    handoffRules: [{ id: 'legal', label: 'Legal', detail: 'Legal threat.', re: /lawyer|court/i }]
  });
  eq(only.checkInbound('Can you give me a discount?').action, 'continue');
  eq(only.checkInbound('My lawyer will call you').rule, 'legal');
});

test('inbound: every default rule has a distinct id', () => {
  const ids = new Set(DEFAULT_HANDOFF_RULES.map((r) => r.id));
  eq(ids.size, DEFAULT_HANDOFF_RULES.length);
});

// ------------------------------------------------------ answer checks
test('answer: an ungrounded turn is handed off', () => {
  const v = book.checkTurn({ reply: 'I am not sure.', grounded: false, citations: [] });
  eq(v.action, 'handoff');
  eq(v.rule, 'out_of_scope');
});
test('answer: requireGrounded false lets an ungrounded turn through', () => {
  const loose = createRulebook({ knowledge, requireGrounded: false });
  eq(loose.checkTurn({ reply: 'We run NEET batches.', citations: [] }).action, 'send');
});
test('answer: a citation that does not exist is handed off', () => {
  const v = book.checkTurn({ reply: 'We have a crash course.', grounded: true, citations: ['course.crash'] });
  eq(v.rule, 'invalid_citation');
});
test('answer: a real citation passes', () => {
  const v = book.checkTurn({ reply: 'The NEET Long Term fee is ₹1,45,000.', grounded: true, citations: ['course.neet-long'] });
  eq(v.action, 'send');
});
test('answer: citing nothing passes', () => {
  eq(book.checkTurn({ reply: 'Batches start at 6:30 am.', citations: [] }).action, 'send');
});
test('answer: an invented fee is handed off', () => {
  const v = book.checkTurn({
    reply: 'The NEET Repeater fee is ₹95,000 for one year.',
    grounded: true,
    citations: ['course.neet-repeater']
  });
  eq(v.action, 'handoff');
  eq(v.rule, 'fee_mismatch');
  eq(v.detail, 'The reply quoted ₹95000, which the business has not published.');
});
test('answer: the published fee passes', () => {
  eq(book.checkTurn({ reply: 'The NEET Repeater fee is ₹1,10,000 for one year.', citations: ['course.neet-repeater'] }).action, 'send');
});
test('answer: a percentage is not a price', () => {
  eq(book.checkTurn({ reply: 'We keep batches at 30 students, which is 20 percent of a lecture hall.', citations: [] }).action, 'send');
});
test('answer: a booking by id inside the offered list passes and resolves the slot', () => {
  const v = book.checkTurn({ reply: 'Booked.', citations: [], bookingSlotId: 'cb-2' }, { offered });
  eq(v.action, 'send');
  eq(v.slot, offered[1]);
});
test('answer: a booking by id outside the offered list is handed off', () => {
  const v = book.checkTurn({ reply: 'Booked for 8 am.', citations: [], bookingSlotId: 'cb-99' }, { offered });
  eq(v.rule, 'booking_outside_slots');
});
test('answer: a legacy slot index resolves 1-based', () => {
  const v = book.checkTurn({ reply: 'Booked.', citations: [], bookingSlotIndex: 1 }, { offered });
  eq(v.slot, offered[0]);
});
test('answer: a slot index past the end is handed off', () => {
  eq(book.checkTurn({ reply: 'Booked.', citations: [], bookingSlotIndex: 9 }, { offered }).rule, 'booking_outside_slots');
});
test('answer: a fourth question is dropped, the reply is still sent', () => {
  const v = book.checkTurn(
    { reply: 'Which batch suits you?', citations: [], asksQuestion: true, questionId: 'batch' },
    { questionsAsked: 3 }
  );
  eq(v.action, 'drop_question');
  eq(v.rule, 'question_budget');
});
test('answer: a third question inside the budget passes', () => {
  const v = book.checkTurn(
    { reply: 'Which batch suits you?', citations: [], asksQuestion: true, questionId: 'batch' },
    { questionsAsked: 2 }
  );
  eq(v.action, 'send');
});
test('answer: the checks run in order, fee before booking', () => {
  const v = book.checkTurn(
    { reply: 'The fee is ₹95,000, booked for tomorrow.', citations: [], bookingSlotId: 'cb-99' },
    { offered }
  );
  eq(v.rule, 'fee_mismatch');
});

// -------------------------------------------------------------- citations
test('one invented citation is enough to hold the reply', () => {
  const v = book.checkTurn({
    reply: 'The NEET Repeater fee is ₹1,10,000 for one year.',
    citations: ['course.neet-repeater', 'course.crash']
  });
  eq(v.action, 'handoff');
  eq(v.rule, 'invalid_citation');
});

// ------------------------------------------------------- caller-supplied rules
test('a handoff rule written with the g flag still matches on the second message', () => {
  const g = createRulebook({
    knowledge,
    handoffRules: [{ id: 'vip', label: 'VIP request', detail: 'Asks for VIP treatment.', re: /vip/gi }]
  });
  eq(g.checkInbound('I want VIP seats').action, 'handoff');
  eq(g.checkInbound('I want VIP seats').action, 'handoff');
});

// ------------------------------------------------------------------ out
console.log(`rulebook: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(' - ' + f);
  process.exit(1);
}
