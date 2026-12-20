import type { KBEntry, Lang, Model, ModelContext, ModelResult, ModelTurn } from './types.ts';

export function detectLang(text: string): Lang {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/\b(hai|kya|kitna|kitni|chahiye|karna|kaise|batao|fee kitni|milega|nahi|bhejo|karo)\b/i.test(text)) return 'hinglish';
  return 'en';
}

/** Fill {{slots}} and {{slot:N}} from the real availability, so a recorded reply never shows a time that is not on offer. */
export function expand(turn: ModelTurn, ctx: ModelContext): ModelTurn {
  const list = ctx.slots
    .slice(0, 4)
    .map((s, i) => `${i + 1}. ${s.label}`)
    .join('\n');
  let reply = turn.reply || '';
  reply = reply.replace(/\{\{slots\}\}/g, list);
  reply = reply.replace(/\{\{slot:(\d+)\}\}/g, (_m, n) => {
    const s = ctx.slots[Number(n) - 1];
    return s ? s.label : '';
  });
  return { ...turn, reply };
}

/** Deterministic pseudo-latency so a recorded run always looks the same. */
function fakeLatency(i: number): number {
  return 700 + ((i * 137) % 620);
}

/**
 * Replays recorded model turns. Used by the fixture so the pipeline and the
 * policy layer can be tested without a network call and without a key.
 */
export class ReplayModel implements Model {
  name = 'replay';
  label = 'Recorded model turns';
  private script: ModelTurn[];
  private i = 0;
  constructor(script: ModelTurn[]) {
    this.script = script;
  }
  async next(ctx: ModelContext): Promise<ModelResult> {
    const turn = this.script[this.i];
    this.i += 1;
    const latencyMs = fakeLatency(this.i);
    if (!turn) {
      return {
        turn: {
          language: detectLang(ctx.inbound),
          reply: 'Thanks, I have noted that. Our counsellor will call you.',
          grounded: true,
          citations: [],
          asks_question: false
        },
        model: this.name,
        latencyMs,
        promptTokens: 0,
        completionTokens: 0
      };
    }
    return { turn: expand({ ...turn }, ctx), model: this.name, latencyMs, promptTokens: 900, completionTokens: 120 };
  }
}

/**
 * An offline stand-in for free typing in the simulator. It is NOT a language
 * model: it matches intent by keyword and composes the reply from the
 * knowledge base, so the policy layer can be exercised without a key.
 */
export class RuleModel implements Model {
  name = 'rule-stand-in';
  label = 'Offline rule stand-in (no language model)';
  private i = 0;
  async next(ctx: ModelContext): Promise<ModelResult> {
    this.i += 1;
    const text = ctx.inbound;
    const low = text.toLowerCase();
    const lang = detectLang(text);
    const pick = (re: RegExp): KBEntry | undefined => ctx.kb.find((e) => re.test(e.text.toLowerCase()) || re.test(e.id));
    const course = pick(/course\./) || ctx.kb[0];
    const turn: ModelTurn = {
      language: lang,
      reply: '',
      grounded: true,
      citations: [],
      asks_question: false,
      intent: 'other',
      confidence: 0.6
    };

    const wantsBooking = /(call|callback|slot|talk|book|appointment|సమయం|बात)/i.test(low);
    const asksFee = /(fee|fees|cost|price|how much|kitna|kitni|ఫీజు|फीस|शुल्क)/i.test(low);
    const asksTiming = /(timing|batch|time|when|schedule|టైమ్|समय|बैच)/i.test(low);
    const asksWhere = /(where|address|location|ఎక్కడ|कहाँ)/i.test(low);
    const asksDemo = /(demo|trial|sample|డెమో|डेमो)/i.test(low);
    const picksSlot = /^\s*([1-8])\s*$/.exec(text);
    const courseAnswer = ctx.conversation.answers.course || '';

    if (picksSlot && ctx.slots.length) {
      const idx = Number(picksSlot[1]);
      if (idx >= 1 && idx <= ctx.slots.length) {
        turn.reply = `Booked: ${ctx.slots[idx - 1].label} with ${ctx.institute.counsellor.name}. You will get a reminder here an hour before.`;
        turn.booking_slot_index = idx;
        turn.intent = 'book';
        return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
      }
    }
    if (wantsBooking) {
      const list = ctx.slots.slice(0, 4).map((s, n) => `${n + 1}. ${s.label}`).join('\n');
      turn.reply = `I can book a ${ctx.institute.counsellor.slots.durationMin} minute callback with ${ctx.institute.counsellor.name}. Reply with the number that suits you:\n${list}`;
      turn.intent = 'offer_slots';
      turn.asks_question = false;
      return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
    }
    if (asksFee && course) {
      turn.reply = `${course.title}. ${course.text.split('. ').slice(1, 3).join('. ')}. Would you like me to book a callback with our counsellor?`;
      turn.citations = [course.id];
      turn.intent = 'answer_fee';
      return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
    }
    if (asksTiming && course) {
      const batches = /Batches: ([^.]+)\./.exec(course.text);
      turn.reply = `${course.title} runs ${batches ? batches[1] : 'in fixed batches'}. Which batch suits your child?`;
      turn.citations = [course.id];
      turn.asks_question = true;
      turn.question_id = 'batch';
      turn.intent = 'answer_timing';
      return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
    }
    if (asksWhere) {
      const addr = ctx.kb.find((e) => e.id === 'policy.address');
      turn.reply = addr ? addr.text : 'The office will confirm the address.';
      turn.citations = addr ? [addr.id] : [];
      turn.intent = 'answer_address';
      return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
    }
    if (asksDemo) {
      const demo = ctx.kb.find((e) => e.id === 'policy.demo');
      turn.reply = (demo ? demo.text : 'A demo class can be arranged.') + ' Shall I book it with the counsellor?';
      turn.citations = demo ? [demo.id] : [];
      turn.intent = 'answer_demo';
      return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
    }
    const topic = course ? course.title : 'our courses';
    turn.reply = `Thanks. We run ${topic}. Which course is your child interested in, and which year?`;
    turn.asks_question = true;
    turn.question_id = courseAnswer ? 'timeline' : 'course';
    turn.lead_fields = { course: courseAnswer || '' };
    turn.intent = 'qualify';
    return { turn, model: this.name, latencyMs: fakeLatency(this.i), promptTokens: 0, completionTokens: 0 };
  }
}

/** The live model: Gemini's free tier, called from the Worker only. */
export class GeminiModel implements Model {
  name = 'gemini';
  label = 'Gemini (live)';
  private apiKey: string;
  private modelName: string;
  constructor(apiKey: string, modelName = 'gemini-2.5-flash') {
    this.apiKey = apiKey;
    this.modelName = modelName;
  }
  async next(ctx: ModelContext): Promise<ModelResult> {
    const t0 = Date.now();
    const body = {
      contents: [{ role: 'user', parts: [{ text: buildPrompt(ctx) }] }],
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 1024,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA
      }
    };
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.modelName}:generateContent?key=${this.apiKey}`;
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error('gemini ' + res.status + ' ' + (await res.text()).slice(0, 300));
    const json: any = await res.json();
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(raw);
    const turn: ModelTurn = {
      language: parsed.language || detectLang(ctx.inbound),
      reply: String(parsed.reply || '').trim(),
      grounded: parsed.grounded !== false,
      citations: Array.isArray(parsed.citations) ? parsed.citations : [],
      asks_question: !!parsed.asks_question,
      question_id: parsed.question_id || undefined,
      booking_slot_index: typeof parsed.booking_slot_index === 'number' ? parsed.booking_slot_index : null,
      booking_slot_id: typeof parsed.booking_slot_id === 'string' && parsed.booking_slot_id ? parsed.booking_slot_id : null,
      lead_fields: parsed.lead_fields || {},
      intent: parsed.intent || 'other',
      confidence: typeof parsed.confidence === 'number' ? parsed.confidence : undefined
    };
    return {
      turn,
      model: this.modelName,
      latencyMs: Date.now() - t0,
      promptTokens: json?.usageMetadata?.promptTokenCount,
      completionTokens: json?.usageMetadata?.candidatesTokenCount
    };
  }
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    language: { type: 'STRING', enum: ['en', 'te', 'hi', 'hinglish'] },
    reply: { type: 'STRING' },
    grounded: { type: 'BOOLEAN' },
    citations: { type: 'ARRAY', items: { type: 'STRING' } },
    asks_question: { type: 'BOOLEAN' },
    question_id: { type: 'STRING' },
    booking_slot_index: { type: 'INTEGER' },
    booking_slot_id: { type: 'STRING' },
    lead_fields: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        course: { type: 'STRING' },
        year: { type: 'STRING' },
        timeline: { type: 'STRING' }
      }
    },
    intent: { type: 'STRING' },
    confidence: { type: 'NUMBER' }
  },
  required: ['language', 'reply', 'grounded', 'citations', 'asks_question']
};

export function buildPrompt(ctx: ModelContext): string {
  const inst = ctx.institute;
  const kb = ctx.kb.map((e) => `[${e.id}] ${e.title}: ${e.text}`).join('\n');
  const slots = ctx.slots.map((s, i) => `${i + 1}. ${s.label} (id ${s.id})`).join('\n');
  const history = ctx.history
    .slice(-8)
    .map((m) => `${m.role === 'parent' ? 'PARENT' : 'AGENT'}: ${m.text}`)
    .join('\n');
  const answers = Object.entries(ctx.conversation.answers)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('; ');
  return `You are the enquiry desk for ${inst.name}, a coaching institute in ${inst.city}. You answer WhatsApp messages from parents and students, at any hour, on the institute's behalf.

YOU MAY DO THESE THINGS ON YOUR OWN
1. Send the first reply.
2. Answer from the KNOWLEDGE BASE below and nothing else.
3. Ask up to ${ctx.questionsLeft} more qualifying question(s), one at a time. Put the field name in question_id (course, year, timeline, name).
4. Offer a callback slot from the list and book it when the parent picks one. Number the slots exactly as they are numbered below, and show every slot's number and time. When the parent picks one, set booking_slot_id to that slot's id and leave booking_slot_index empty. Do not book any other time.

YOU MUST NOT DO THESE
- Never state a fee, date, result, rank, discount, scholarship, refund or seat guarantee that is not in the knowledge base.
- Never discuss a fee concession, a refund, a scholarship, or confirm a seat. If the parent raises one, set grounded to false.
- Never invent a statistic or a success rate.
- Never promise an admission.

HOW TO USE THE KNOWLEDGE BASE
- Only these four topics are routed to the counsellor: refunds, scholarships or fee concessions, results or ranks, hostel or transport. For those, say the counsellor will answer it and set grounded to false.
- Never quote a knowledge-base entry word for word to the parent. Write it as a person would say it.
- A request for a time that is not on offer is not an escalation. Say which times are free and offer the numbered slots.

LANGUAGE
Reply in the parent's language: English, Telugu, Hindi, or the Hinglish mix they used.

KNOWLEDGE BASE
${kb || '(nothing matched this message)'}

CALLBACK SLOTS ON OFFER
${slots || '(none available)'}

WHAT WE ALREADY KNOW
${answers || '(nothing yet)'}

CONVERSATION SO FAR
${history || '(this is the first message)'}

NEW MESSAGE FROM THE PARENT
${ctx.inbound}

Return JSON only.`;
}
