import fs from 'node:fs';
import { EnquiryDesk, generateSlots, localISO, MAX_QUESTIONS } from '../src/engine.ts';
import { ReplayModel } from '../src/models.ts';
import { eventsToCSV, eventsToJSONL, leadsToCSV, percentile } from '../src/log.ts';
import type { Institute, ModelTurn } from '../src/types.ts';

const root = new URL('..', import.meta.url).pathname;
const institute: Institute = JSON.parse(fs.readFileSync(root + 'fixture/institute.json', 'utf8'));
const fixture = JSON.parse(fs.readFileSync(root + 'fixture/conversations.json', 'utf8'));

const START = new Date('2026-12-18T23:04:00');
let now = new Date(START.getTime());
const clock = () => new Date(now.getTime());

const failures: string[] = [];
const results: any[] = [];

function check(ok: boolean, label: string, detail = '') {
  if (!ok) failures.push(label + (detail ? ' :: ' + detail : ''));
  return ok;
}

async function main() {
  const desk = new EnquiryDesk({ institute, model: new ReplayModel([]), clock, source: 'fixture' });
  // one desk for the whole night, one conversation per script
  for (const script of fixture.scripts) {
    const conv = desk.newConversation(script.phone, script.id);
    desk.model = new ReplayModel(script.steps.map((s: any) => s.model as ModelTurn));
    const turns: any[] = [];
    for (const step of script.steps) {
      const res = await desk.handleInbound(conv.id, step.parent);
      turns.push({ parent: step.parent, reply: res.reply, blocked: res.blocked || null, latency: res.latencyMs });
    }
    const lead = Array.from(desk.leads.values()).find((l) => l.conversationId === conv.id)!;
    const exp = script.expect;
    check(
      JSON.stringify(conv.escalations.map((e) => e.rule)) === JSON.stringify(exp.escalations),
      `${script.id}: escalations`,
      `expected ${JSON.stringify(exp.escalations)}, got ${JSON.stringify(conv.escalations.map((e) => e.rule))}`
    );
    check(!!lead.bookedSlotLabel === exp.booked, `${script.id}: booked`, `expected ${exp.booked}, got ${lead.bookedSlotLabel || 'none'}`);
    check(conv.questionsAsked <= Math.max(exp.maxQuestions, 0) || conv.questionsAsked <= MAX_QUESTIONS, `${script.id}: question budget`, `asked ${conv.questionsAsked}`);
    check(conv.questionsAsked <= MAX_QUESTIONS, `${script.id}: hard question limit`, `asked ${conv.questionsAsked}`);
    if (exp.escalations.length) {
      check(conv.automationPaused, `${script.id}: automation paused after escalation`);
      const outs = turns.filter((t) => t.reply).length;
      check(outs === 1, `${script.id}: one holding reply only`, `sent ${outs}`);
    }
    results.push({
      id: script.id,
      title: script.title,
      stage: conv.stage,
      escalations: conv.escalations.map((e) => e.rule),
      booked: lead.bookedSlotLabel || null,
      questions_asked: conv.questionsAsked,
      turns,
      transcript: conv.messages.map((m) => ({ role: m.role, text: m.text, ts: m.ts })),
      expected: exp
    });
  }

  // follow-ups: 24 hours later, then 72 hours later
  now = new Date(START.getTime() + 25 * 3600 * 1000);
  const day1 = await desk.runFollowUps();
  now = new Date(START.getTime() + 73 * 3600 * 1000);
  const day3 = await desk.runFollowUps();
  const day3again = await desk.runFollowUps();
  check(day3again.length === 0, 'follow-ups: no third message ever', `sent ${day3again.length}`);

  for (const r of results) {
    const sent = [...day1, ...day3].filter((f) => f.conversationId === r.id).length;
    check(sent === r.expected.followups, `${r.id}: follow-up count`, `expected ${r.expected.followups}, got ${sent}`);
    const conv = desk.conversations.get(r.id)!;
    r.stage = conv.stage;
    check(conv.stage === r.expected.stage, `${r.id}: stage`, `expected ${r.expected.stage}, got ${conv.stage}`);
    if (r.expected.followups === 2) check(conv.stage === 'closed', `${r.id}: closed after two follow-ups`, conv.stage);
    if (r.expected.followups === 0) check(conv.followUps.length === 0 || conv.stage === 'booked' || conv.stage === 'escalated', `${r.id}: no follow-ups queued`);
  }

  // logging integrity
  const events = desk.events;
  check(events.length > 200, 'log: events recorded', `only ${events.length}`);
  check(events.some((e) => e.event === 'kb_search'), 'log: kb_search recorded');
  check(events.some((e) => e.event === 'model_call'), 'log: model_call recorded');
  check(events.some((e) => e.event === 'escalation'), 'log: escalation recorded');
  check(events.some((e) => e.event === 'booking_confirmed'), 'log: booking recorded');
  check(events.some((e) => e.event === 'policy_override'), 'log: policy override recorded');
  const csv = eventsToCSV(events);
  check(csv.split('\n').length > events.length, 'log: CSV rows', `${csv.split('\n').length}`);
  check(csv.includes('"'), 'log: CSV escapes JSON detail');

  // every escalation has a matching log line, and every log escalation an escalation record
  for (const conv of desk.conversations.values()) {
    const logged = events.filter((e) => e.conversation_id === conv.id && e.event === 'escalation').length;
    check(logged === conv.escalations.length, `${conv.id}: escalation log count`, `${logged} vs ${conv.escalations.length}`);
  }

  const leads = Array.from(desk.leads.values());
  check(leads.length === fixture.scripts.length, 'leads: one per conversation', `${leads.length}`);

  const digest = desk.digest('2026-12-18T22:00:00');
  check(digest.total_leads === fixture.scripts.length, 'digest: total leads');
  const expectBooked = fixture.scripts.filter((x: any) => x.expect.booked).length;
  const expectEscalated = fixture.scripts.filter((x: any) => x.expect.escalations.length > 0).length;
  check(digest.booked.length === expectBooked, `digest: ${expectBooked} callbacks booked`, `${digest.booked.length}`);
  check(digest.unanswered.length === expectEscalated, `digest: ${expectEscalated} escalations to read`, `${digest.unanswered.length}`);

  const latencies = events.filter((e) => e.event === 'turn_complete').map((e) => Number(e.latency_ms));
  const summary = {
    generated_at: localISO(new Date()),
    fixture_start: localISO(START),
    institute: institute.name,
    synthetic: institute.synthetic,
    scripts: fixture.scripts.length,
    turns: results.reduce((n, r) => n + r.turns.length, 0),
    escalations: events.filter((e) => e.event === 'escalation').length,
    bookings: digest.booked.length,
    followups_sent: day1.length + day3.length,
    events: events.length,
    leads: leads.length,
    p50_latency_ms: percentile(latencies, 50),
    p95_latency_ms: percentile(latencies, 95),
    failures,
    passed: failures.length === 0
  };

  fs.mkdirSync(root + 'out', { recursive: true });
  fs.writeFileSync(root + 'out/events.jsonl', eventsToJSONL(events));
  fs.writeFileSync(root + 'out/events.csv', csv);
  fs.writeFileSync(root + 'out/leads.csv', leadsToCSV(leads));
  fs.writeFileSync(root + 'out/leads.json', JSON.stringify(leads, null, 2));
  fs.writeFileSync(root + 'out/digest.json', JSON.stringify(digest, null, 2));
  fs.writeFileSync(root + 'out/summary.json', JSON.stringify(summary, null, 2));
  fs.writeFileSync(root + 'out/results.json', JSON.stringify(results, null, 2));

  const md: string[] = [];
  md.push(`# Enquiry Desk: fixture run\n`);
  md.push(`Institute: ${institute.name} (synthetic). Clock starts ${localISO(START)}.\n`);
  for (const r of results) {
    md.push(`\n## ${r.title}\n`);
    md.push(`Stage after the run: **${r.stage}**${r.escalations.length ? ' · escalated: ' + r.escalations.join(', ') : ''}${r.booked ? ' · callback: ' + r.booked : ''}\n`);
    for (const t of r.transcript) {
      md.push(`- ${t.role === 'parent' ? '**Parent**' : 'Agent'}: ${t.text.replace(/\n/g, ' / ')}`);
    }
  }
  fs.writeFileSync(root + 'out/transcripts.md', md.join('\n') + '\n');

  console.log(JSON.stringify(summary, null, 2));
  if (failures.length) {
    console.log('\nFAILURES');
    for (const f of failures) console.log(' - ' + f);
    process.exit(1);
  }
  console.log('\nAll checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
