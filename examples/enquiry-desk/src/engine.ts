import type {
  Conversation, Escalation, FollowUp, Institute, KBEntry, Lead, Lang, LogEvent,
  Model, ModelResult, ModelTurn, Slot, Store
} from './types.ts';
import { allowedMoney, buildKB, searchKB } from './kb.ts';
import { createRulebook } from '../../../src/rulebook/index.ts';
import type { Rulebook } from '../../../src/rulebook/index.ts';
import { percentile } from './log.ts';

export const MAX_QUESTIONS = 3;
export const FOLLOW_UP_HOURS: Array<24 | 72> = [24, 72];

let counter = 0;
function nextId(prefix: string): string {
  counter += 1;
  return prefix + '-' + counter.toString(36);
}

const pad = (n: number) => (n < 10 ? '0' + n : String(n));

export function localISO(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtSlot(d: Date): string {
  const h24 = d.getHours();
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  const suffix = h24 < 12 ? 'am' : 'pm';
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${h}:${pad(d.getMinutes())} ${suffix}`;
}

/** Callback slots on offer, from the institute's own availability rules. */
export function generateSlots(institute: Institute, now: Date, count = 8): Slot[] {
  const out: Slot[] = [];
  const cfg = institute.counsellor.slots;
  for (const dayAhead of cfg.daysAhead) {
    for (const t of cfg.times) {
      const d = new Date(now.getTime());
      d.setDate(d.getDate() + dayAhead);
      if ((cfg.closedWeekdays || []).includes(d.getDay())) continue;
      const [h, m] = t.split(':').map(Number);
      d.setHours(h, m, 0, 0);
      if (d.getTime() <= now.getTime() + 60 * 60 * 1000) continue;
      out.push({
        id: `cb-${localISO(d).slice(0, 10)}-${t.replace(':', '')}`,
        startISO: localISO(d),
        label: fmtSlot(d)
      });
      if (out.length >= count) return out;
    }
  }
  return out;
}

function holdReply(institute: Institute, lang: Lang): string {
  const who = institute.counsellor.name;
  if (lang === 'te') {
    return `తెలియజేసినందుకు ధన్యవాదాలు. ఈ విషయాన్ని ${who} గారికి పంపుతున్నాను, వారు మీకు నేరుగా సమాధానం ఇస్తారు.`;
  }
  if (lang === 'hi') {
    return `बताने के लिए धन्यवाद। मैं यह बात ${who} जी को भेज रहा हूँ, वे आपसे सीधे बात करेंगे।`;
  }
  return `Thanks for telling me. I am passing this to ${who}, who will reply to you personally. I will not answer this one myself.`;
}

function closeLine(institute: Institute, lang: Lang): string {
  if (lang === 'te') {
    return `సరే, ${institute.name} నుండి ఇంతే. మీకు ఏమైనా కావాలంటే ఇక్కడ మెసేజ్ చేయండి.`;
  }
  if (lang === 'hi') {
    return `ठीक है, ${institute.name} की ओर से बस इतना ही। कुछ और चाहिए तो यहीं लिखिए।`;
  }
  return `That is everything from ${institute.name}. If you need anything else, reply here.`;
}

function followUpText(institute: Institute, lang: Lang, kind: '24h' | '72h', course: string | undefined): string {
  const topic = course || 'your enquiry';
  if (kind === '24h') {
    if (lang === 'te') return `${institute.name} నుండి. ${topic} గురించి మీరు అడిగారు. కౌన్సిలర్‌తో కాల్ బుక్ చేయమంటారా?`;
    if (lang === 'hi') return `${institute.name} की ओर से। आपने ${topic} के बारे में पूछा था। काउंसलर से कॉल बुक कर दूँ?`;
    return `${institute.name} here. You asked about ${topic}. Shall I book a callback with our counsellor?`;
  }
  if (lang === 'te') return `చివరి మెసేజ్: ${topic} గురించి మాట్లాడాలంటే ఇక్కడ రిప్లై చేయండి. లేకపోతే ఇక మెసేజ్ చేయను.`;
  if (lang === 'hi') return `आखिरी संदेश: ${topic} पर बात करनी हो तो यहीं जवाब दीजिए। नहीं तो मैं और संदेश नहीं भेजूँगा।`;
  return `One last message: if you still want to talk about ${topic}, reply here and I will arrange it. If not, I will not message again.`;
}

export interface AgentOptions {
  institute: Institute;
  model: Model;
  clock?: () => Date;
  source?: string;
}

export interface TurnResult {
  reply: string | null;
  conversation: Conversation;
  escalation?: Escalation;
  lead: Lead;
  latencyMs: number;
  model?: string;
  blocked?: string;
}

export class EnquiryDesk {
  institute: Institute;
  model: Model;
  clock: () => Date;
  source: string;
  kb: KBEntry[];
  rulebook: Rulebook;
  events: LogEvent[] = [];
  outbox: Array<{ ts: string; conversation_id: string; to: string; text: string }> = [];
  conversations = new Map<string, Conversation>();
  leads = new Map<string, Lead>();

  constructor(opts: AgentOptions) {
    this.institute = opts.institute;
    this.model = opts.model;
    this.clock = opts.clock || (() => new Date());
    this.source = opts.source || 'simulator';
    this.kb = buildKB(opts.institute);
    // The guardrail layer, built from what this institute has published.
    this.rulebook = createRulebook({
      knowledge: {
        ids: this.kb.map((e) => e.id),
        amounts: Array.from(allowedMoney(this.kb))
      },
      questionBudget: MAX_QUESTIONS
    });
  }

  log(conversationId: string, event: string, data: Record<string, unknown> = {}): LogEvent {
    const ev: LogEvent = { ts: localISO(this.clock()), conversation_id: conversationId, event, ...data };
    this.events.push(ev);
    return ev;
  }

  newConversation(phone: string, id?: string, createdAt?: Date): Conversation {
    const now = createdAt || this.clock();
    const conv: Conversation = {
      id: id || nextId('conv'),
      phone,
      language: 'en',
      stage: 'new',
      turn: 0,
      questionsAsked: 0,
      answers: {},
      messages: [],
      escalations: [],
      followUps: [],
      offeredSlotIds: [],
      automationPaused: false,
      createdAt: localISO(now),
      updatedAt: localISO(now)
    };
    this.conversations.set(conv.id, conv);
    this.log(conv.id, 'conversation_started', { phone });
    return conv;
  }

  slots(conv: Conversation): Slot[] {
    const all = generateSlots(this.institute, this.clock());
    const taken = conv.bookedSlotId;
    return all.filter((s) => s.id !== taken);
  }

  private send(conv: Conversation, text: string): void {
    const ts = localISO(this.clock());
    conv.messages.push({ role: 'agent', text, ts, lang: conv.language });
    this.outbox.push({ ts, conversation_id: conv.id, to: conv.phone, text });
    this.log(conv.id, 'outbound', { channel: 'whatsapp', to: conv.phone, chars: text.length, text });
  }

  private saveLead(conv: Conversation): Lead {
    const existing = this.leads.get(conv.id);
    const lead: Lead = {
      id: existing ? existing.id : nextId('lead'),
      conversationId: conv.id,
      phone: conv.phone,
      name: conv.parentName,
      language: conv.language,
      courseInterest: conv.answers.course || conv.answers.course_interest,
      answers: { ...conv.answers },
      stage: conv.stage,
      bookedSlotId: conv.bookedSlotId,
      bookedSlotLabel: conv.bookedSlotLabel,
      escalated: conv.escalations.length > 0,
      escalationRules: conv.escalations.map((e) => e.rule),
      turns: conv.turn,
      createdAt: existing ? existing.createdAt : localISO(this.clock()),
      updatedAt: localISO(this.clock()),
      source: this.source
    };
    this.leads.set(conv.id, lead);
    this.log(conv.id, 'lead_saved', {
      lead_id: lead.id,
      stage: lead.stage,
      course: lead.courseInterest || null,
      booked: lead.bookedSlotLabel || null,
      escalated: lead.escalated
    });
    return lead;
  }

  private escalate(conv: Conversation, rule: string, label: string, detail: string): Escalation {
    const esc: Escalation = { rule, label, detail, at: localISO(this.clock()), turn: conv.turn };
    conv.escalations.push(esc);
    conv.stage = 'escalated';
    conv.automationPaused = true;
    conv.followUps = conv.followUps.filter((f) => f.sent);
    this.log(conv.id, 'escalation', { rule, label, detail });
    return esc;
  }

  private scheduleFollowUps(conv: Conversation): void {
    const base = this.clock().getTime();
    conv.followUps = FOLLOW_UP_HOURS.map((h) => ({
      kind: (h === 24 ? '24h' : '72h') as '24h' | '72h',
      dueAt: localISO(new Date(base + h * 3600 * 1000)),
      sent: false
    }));
    this.log(conv.id, 'followups_scheduled', { due: conv.followUps.map((f) => f.dueAt) });
  }

  async handleInbound(conversationId: string, text: string): Promise<TurnResult> {
    const conv = this.conversations.get(conversationId);
    if (!conv) throw new Error('unknown conversation ' + conversationId);
    const started = Date.now();
    conv.turn += 1;
    conv.updatedAt = localISO(this.clock());
    conv.messages.push({ role: 'parent', text, ts: localISO(this.clock()) });
    this.log(conv.id, 'inbound', { chars: text.length, turn: conv.turn, text });

    if (conv.automationPaused) {
      this.log(conv.id, 'inbound_ignored', { reason: 'conversation escalated, a human owns it now' });
      return { reply: null, conversation: conv, lead: this.saveLead(conv), latencyMs: 0, blocked: 'paused' };
    }

    // 1. The handoff rules run before the model ever sees the message.
    const inbound = this.rulebook.checkInbound(text);
    if (inbound.action === 'handoff') {
      this.log(conv.id, 'handoff_rule_matched', { rule: inbound.rule, matched: inbound.matched });
      const esc = this.escalate(conv, inbound.rule!, inbound.label!, inbound.detail!);
      const reply = holdReply(this.institute, conv.language);
      this.send(conv, reply);
      return { reply, conversation: conv, escalation: esc, lead: this.saveLead(conv), latencyMs: Date.now() - started, blocked: inbound.rule };
    }

    // 2. Retrieve from the knowledge base.
    const contextText = [conv.answers.course, conv.answers.year, conv.answers.batch]
      .concat(conv.messages.slice(-4).map((m) => m.text))
      .filter(Boolean)
      .join(' ');
    // Retrieval is logged and used as a citation hint, but the model gets the
    // whole knowledge base: it is small, and keyword matching fails on Telugu
    // and Hindi scripts, which was escalating every non-English conversation.
    const kbHits = searchKB(this.kb, text, 3, contextText);
    this.log(conv.id, 'kb_search', {
      query: text.slice(0, 120),
      hits: kbHits.map((e) => e.id),
      sent_to_model: this.kb.length
    });
    const kb = this.kb;

    const slots = this.slots(conv);
    if (conv.offeredSlotIds.length === 0 && slots.length) {
      conv.offeredSlotIds = slots.map((s) => s.id);
    }

    // 3. Ask the model for a turn.
    const questionsLeft = Math.max(0, MAX_QUESTIONS - conv.questionsAsked);
    let res: ModelResult;
    try {
      res = await this.model.next({
        institute: this.institute,
        conversation: conv,
        inbound: text,
        kb,
        slots,
        questionsLeft,
        history: conv.messages.slice(0, -1)
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.log(conv.id, 'model_error', { message });
      const esc = this.escalate(conv, 'model_error', 'The agent could not answer', message);
      const reply = holdReply(this.institute, conv.language);
      this.send(conv, reply);
      return { reply, conversation: conv, escalation: esc, lead: this.saveLead(conv), latencyMs: Date.now() - started, blocked: 'model_error' };
    }

    const turn = res.turn;
    conv.language = turn.language || conv.language;
    if (turn.lead_fields) {
      for (const [k, v] of Object.entries(turn.lead_fields)) {
        if (v) conv.answers[k] = String(v);
      }
      if (turn.lead_fields.name) conv.parentName = turn.lead_fields.name;
    }
    this.log(conv.id, 'model_call', {
      model: res.model,
      latency_ms: res.latencyMs,
      prompt_tokens: res.promptTokens,
      completion_tokens: res.completionTokens,
      grounded: turn.grounded,
      citations: turn.citations,
      asks_question: turn.asks_question,
      question_id: turn.question_id || null,
      booking_slot_index: turn.booking_slot_index ?? null
    });

    // 4. The guardrail layer: the model's turn is only a proposal.
    const verdict = this.rulebook.checkTurn(
      {
        reply: turn.reply,
        grounded: turn.grounded,
        citations: turn.citations,
        asksQuestion: turn.asks_question,
        questionId: turn.question_id,
        bookingSlotId: turn.booking_slot_id,
        bookingSlotIndex: turn.booking_slot_index
      },
      { questionsAsked: conv.questionsAsked, offered: slots }
    );
    if (verdict.action === 'handoff') {
      this.log(conv.id, 'policy_block', { rule: verdict.rule, reply: turn.reply });
      const esc = this.escalate(conv, verdict.rule!, verdict.label!, verdict.detail!);
      const reply = holdReply(this.institute, conv.language);
      this.send(conv, reply);
      return { reply, conversation: conv, escalation: esc, lead: this.saveLead(conv), latencyMs: Date.now() - started, model: res.model, blocked: verdict.rule };
    }

    let reply = turn.reply;
    if (verdict.action === 'drop_question') {
      this.log(conv.id, 'policy_override', {
        kind: 'question_budget',
        detail: `Model asked a ${conv.questionsAsked + 1}th qualifying question; the limit is ${MAX_QUESTIONS}. Question dropped.`
      });
      reply = closeLine(this.institute, conv.language);
    } else if (turn.asks_question && turn.question_id) {
      conv.questionsAsked += 1;
    }

    if (verdict.slot) {
      conv.bookedSlotId = verdict.slot.id;
      conv.bookedSlotLabel = verdict.slot.label;
      conv.stage = 'booked';
      conv.followUps = [];
      this.log(conv.id, 'booking_confirmed', {
        slot_id: verdict.slot.id,
        slot: verdict.slot.label,
        counsellor: this.institute.counsellor.name
      });
    } else {
      const stageNow: string = conv.stage;
      if (stageNow === 'new' || stageNow === 'qualifying') conv.stage = 'qualifying';
    }

    this.send(conv, reply);
    if (conv.stage === 'qualifying' || conv.stage === 'new') this.scheduleFollowUps(conv);
    const lead = this.saveLead(conv);
    const latencyMs = Math.max(res.latencyMs || 0, Date.now() - started);
    this.log(conv.id, 'turn_complete', { latency_ms: latencyMs, stage: conv.stage, questions_asked: conv.questionsAsked });
    return { reply, conversation: conv, lead, latencyMs, model: res.model };
  }

  /** The follow-up worker. Call on a schedule; it only sends what is due. */
  async runFollowUps(now?: Date): Promise<Array<{ conversationId: string; kind: string; text: string }>> {
    const at = now || this.clock();
    const sent: Array<{ conversationId: string; kind: string; text: string }> = [];
    for (const conv of this.conversations.values()) {
      if (conv.automationPaused || conv.stage === 'booked' || conv.stage === 'escalated' || conv.stage === 'closed') continue;
      for (const f of conv.followUps) {
        if (f.sent) continue;
        if (new Date(f.dueAt).getTime() > at.getTime()) continue;
        const text = followUpText(this.institute, conv.language, f.kind, conv.answers.course || conv.answers.course_interest);
        f.sent = true;
        f.text = text;
        conv.messages.push({ role: 'agent', text, ts: localISO(at), lang: conv.language });
        this.outbox.push({ ts: localISO(at), conversation_id: conv.id, to: conv.phone, text });
        this.log(conv.id, 'followup_sent', { kind: f.kind, due_at: f.dueAt });
        sent.push({ conversationId: conv.id, kind: f.kind, text });
        if (f.kind === '72h') {
          conv.stage = 'closed';
          this.log(conv.id, 'conversation_closed', { reason: 'two follow-ups sent, no reply' });
          this.saveLead(conv);
        }
      }
    }
    return sent;
  }

  digest(sinceISO: string): Digest {
    const convs = Array.from(this.conversations.values());
    const leads = Array.from(this.leads.values());
    const fresh = convs.filter((c) => c.createdAt >= sinceISO);
    const booked = leads.filter((l) => l.stage === 'booked');
    const escalated = leads.filter((l) => l.escalated);
    const unanswered = convs
      .filter((c) => c.escalations.length)
      .map((c) => {
        const lastParent = [...c.messages].reverse().find((m) => m.role === 'parent');
        return {
          conversation_id: c.id,
          phone: c.phone,
          rule: c.escalations[0].rule,
          label: c.escalations[0].label,
          question: lastParent ? lastParent.text : '',
          at: c.escalations[0].at
        };
      });
    const latencies = this.events
      .filter((e) => e.event === 'turn_complete')
      .map((e) => Number(e.latency_ms) || 0);
    return {
      since: sinceISO,
      new_leads: fresh.length,
      total_leads: leads.length,
      booked: booked.map((l) => ({
        name: l.name || 'parent',
        phone: l.phone,
        course: l.courseInterest || 'not stated',
        slot: l.bookedSlotLabel || ''
      })),
      escalated,
      unanswered,
      p50_latency_ms: percentile(latencies, 50),
      p95_latency_ms: percentile(latencies, 95)
    };
  }
}

export interface Digest {
  since: string;
  new_leads: number;
  total_leads: number;
  booked: Array<{ name: string; phone: string; course: string; slot: string }>;
  escalated: Lead[];
  unanswered: Array<{ conversation_id: string; phone: string; rule: string; label: string; question: string; at: string }>;
  p50_latency_ms: number;
  p95_latency_ms: number;
}

/** A memory store for tests and the simulator. */
export class MemoryStore implements Store {
  convs = new Map<string, Conversation>();
  leadMap = new Map<string, Lead>();
  async saveConversation(c: Conversation) { this.convs.set(c.id, c); }
  async saveLead(l: Lead) { this.leadMap.set(l.conversationId, l); }
  async getConversation(id: string) { return this.convs.get(id) || null; }
  async listConversations() { return Array.from(this.convs.values()); }
  async listLeads() { return Array.from(this.leadMap.values()); }
}
