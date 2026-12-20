/**
 * The Enquiry Desk on a Cloudflare Worker (free plan).
 *
 * Routes
 *   GET  /health                 liveness
 *   GET  /api/digest             the counsellor's morning list
 *   GET  /api/leads.csv          every lead
 *   GET  /api/events.csv         the full event log as CSV
 *   GET  /api/events.jsonl       the full event log as JSON lines
 *   POST /api/sim                one turn for the judge simulator (CORS)
 *   GET  /webhook                WhatsApp Cloud API verification
 *   POST /webhook                WhatsApp inbound message
 *   scheduled()                  follow-ups, twice an hour
 *
 * Bindings (wrangler.toml): KV (state), GEMINI_API_KEY, WHATSAPP_TOKEN,
 * WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, SHEET_WEBHOOK.
 */
import { EnquiryDesk } from '../src/engine.ts';
import { GeminiModel } from '../src/models.ts';
import { eventsToCSV, eventsToJSONL, leadsToCSV } from '../src/log.ts';
import type { Conversation, Institute, Lead, Store } from '../src/types.ts';
import INSTITUTE_JSON from '../fixture/institute.json';

const institute = INSTITUTE_JSON as unknown as Institute;

interface KVNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  list(options: { prefix: string; cursor?: string }): Promise<{ keys: Array<{ name: string }>; cursor?: string; list_complete?: boolean }>;
}

export interface Env {
  STATE: KVNamespace;
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  WHATSAPP_TOKEN?: string;
  WHATSAPP_PHONE_ID?: string;
  WHATSAPP_VERIFY_TOKEN?: string;
  WHATSAPP_APP_SECRET?: string;
  SHEET_WEBHOOK?: string;
  ALLOWED_ORIGIN?: string;
}

class KvStore implements Store {
  constructor(private kv: KVNamespace) {}
  async saveConversation(c: Conversation) {
    await this.kv.put('conv:' + c.id, JSON.stringify(c));
  }
  async saveLead(l: Lead) {
    await this.kv.put('lead:' + l.conversationId, JSON.stringify(l));
  }
  async getConversation(id: string) {
    const raw = await this.kv.get('conv:' + id);
    return raw ? (JSON.parse(raw) as Conversation) : null;
  }
  private async keys(prefix: string) {
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.kv.list({ prefix, cursor });
      for (const k of page.keys) out.push(k.name);
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
    return out;
  }
  async listConversations() {
    const out: Conversation[] = [];
    for (const k of await this.keys('conv:')) {
      const raw = await this.kv.get(k);
      if (raw) out.push(JSON.parse(raw));
    }
    return out;
  }
  async listLeads() {
    const out: Lead[] = [];
    for (const k of await this.keys('lead:')) {
      const raw = await this.kv.get(k);
      if (raw) out.push(JSON.parse(raw));
    }
    return out;
  }
}

async function loadDesk(env: Env) {
  const store = new KvStore(env.STATE);
  const desk = new EnquiryDesk({
    institute,
    model: new GeminiModel(env.GEMINI_API_KEY, env.GEMINI_MODEL || 'gemini-2.5-flash'),
    source: 'whatsapp'
  });
  for (const c of await store.listConversations()) desk.conversations.set(c.id, c);
  for (const l of await store.listLeads()) desk.leads.set(l.conversationId, l);
  const eventsRaw = await env.STATE.get('log:events');
  if (eventsRaw) desk.events = JSON.parse(eventsRaw);
  return { desk, store };
}

async function persist(env: Env, desk: EnquiryDesk, store: Store) {
  for (const c of desk.conversations.values()) await store.saveConversation(c);
  for (const l of desk.leads.values()) await store.saveLead(l);
  const tail = desk.events.slice(-2000);
  await env.STATE.put('log:events', JSON.stringify(tail));
}

function cors(env: Env) {
  return {
    'access-control-allow-origin': env.ALLOWED_ORIGIN || '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type'
  };
}

async function verifyMetaSignature(secret: string, body: string, header: string | null): Promise<boolean> {
  if (!header || !header.startsWith('sha256=')) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  const hex = Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return hex === header.slice(7);
}

async function sendWhatsApp(env: Env, to: string, text: string) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID) return;
  await fetch(`https://graph.facebook.com/v20.0/${env.WHATSAPP_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.WHATSAPP_TOKEN },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } })
  });
}

async function appendToSheet(env: Env, lead: Lead) {
  if (!env.SHEET_WEBHOOK) return;
  await fetch(env.SHEET_WEBHOOK, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(lead)
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const h = cors(env);

    if (request.method === 'OPTIONS') return new Response(null, { headers: h });

    if (url.pathname === '/health') return Response.json({ ok: true, institute: institute.name });

    if (url.pathname === '/api/leads.csv') {
      const { desk } = await loadDesk(env);
      return new Response(leadsToCSV(Array.from(desk.leads.values())), {
        headers: { ...h, 'content-type': 'text/csv; charset=utf-8' }
      });
    }
    if (url.pathname === '/api/events.csv' || url.pathname === '/api/events.jsonl') {
      const { desk } = await loadDesk(env);
      const csv = url.pathname.endsWith('.csv');
      return new Response(csv ? eventsToCSV(desk.events) : eventsToJSONL(desk.events), {
        headers: { ...h, 'content-type': csv ? 'text/csv; charset=utf-8' : 'application/x-ndjson' }
      });
    }
    if (url.pathname === '/api/digest') {
      const { desk } = await loadDesk(env);
      const since = url.searchParams.get('since') || new Date(Date.now() - 864e5).toISOString();
      return Response.json(desk.digest(since), { headers: h });
    }

    // The judge simulator posts here. One turn per call, same agent as WhatsApp.
    if (url.pathname === '/api/sim' && request.method === 'POST') {
      const body = (await request.json()) as { conversation_id?: string; text?: string };
      if (!body.text) return Response.json({ error: 'text is required' }, { status: 400, headers: h });
      const { desk, store } = await loadDesk(env);
      let id = body.conversation_id;
      if (!id || !desk.conversations.get(id)) {
        const conv = desk.newConversation('+91 90000 09999');
        id = conv.id;
      }
      const result = await desk.handleInbound(id, body.text);
      await persist(env, desk, store);
      return Response.json(
        {
          conversation_id: id,
          reply: result.reply,
          stage: result.conversation.stage,
          escalation: result.escalation || null,
          lead: result.lead,
          events: desk.events.filter((e) => e.conversation_id === id).slice(-12)
        },
        { headers: h }
      );
    }

    if (url.pathname === '/webhook' && request.method === 'GET') {
      if (url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.WHATSAPP_VERIFY_TOKEN) {
        return new Response(url.searchParams.get('hub.challenge') || '', { status: 200 });
      }
      return new Response('forbidden', { status: 403 });
    }

    if (url.pathname === '/webhook' && request.method === 'POST') {
      const raw = await request.text();
      if (env.WHATSAPP_APP_SECRET) {
        const ok = await verifyMetaSignature(env.WHATSAPP_APP_SECRET, raw, request.headers.get('x-hub-signature-256'));
        if (!ok) return new Response('bad signature', { status: 401 });
      }
      const payload = JSON.parse(raw);
      const msg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      if (!msg || msg.type !== 'text') return new Response('ok');
      const from = msg.from as string;
      const text = msg.text?.body as string;
      const { desk, store } = await loadDesk(env);
      const existing = Array.from(desk.conversations.values()).find((c) => c.phone === '+' + from);
      const conv = existing || desk.newConversation('+' + from);
      const result = await desk.handleInbound(conv.id, text);
      if (result.reply) await sendWhatsApp(env, from, result.reply);
      if (result.lead) await appendToSheet(env, result.lead);
      await persist(env, desk, store);
      return new Response('ok');
    }

    return new Response('not found', { status: 404 });
  },

  async scheduled(_event: ScheduledEvent, env: Env) {
    const { desk, store } = await loadDesk(env);
    const sent = await desk.runFollowUps();
    for (const f of sent) {
      const conv = desk.conversations.get(f.conversationId);
      if (conv) await sendWhatsApp(env, conv.phone.replace(/[^0-9]/g, ''), f.text);
    }
    const digest = desk.digest(new Date(Date.now() - 864e5).toISOString());
    await env.STATE.put('digest:latest', JSON.stringify(digest));
    await persist(env, desk, store);
  }
};

interface ScheduledEvent {
  scheduledTime: number;
  cron: string;
}
