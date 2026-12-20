// Shared types for the Enquiry Desk agent.
// Pure TypeScript: no Node or browser APIs, so the same source runs in the
// Cloudflare Worker, in the test harness, and inside the judge simulator.

export type Lang = 'en' | 'te' | 'hi' | 'hinglish';

export interface Course {
  id: string;
  name: string;
  duration: string;
  fee: string;
  feePerYear?: string;
  batches: string[];
  seats: number;
  includes: string[];
  eligibility: string;
}

export interface Policy {
  id: string;
  title: string;
  text: string;
  keywords: string[];
  answerable: boolean;
}

export interface Slot {
  id: string;
  startISO: string;
  label: string;
}

export interface Institute {
  id: string;
  name: string;
  synthetic: boolean;
  city: string;
  address: string;
  phone: string;
  languages: Lang[];
  courses: Course[];
  policies: Policy[];
  counsellor: {
    name: string;
    role: string;
    slots: { daysAhead: number[]; times: string[]; durationMin: number; closedWeekdays?: number[] };
  };
  escalationTopics: string[];
}

export interface KBEntry {
  id: string;
  title: string;
  text: string;
  keywords: string[];
  money: string[];
}

export interface ModelTurn {
  language: Lang;
  reply: string;
  grounded: boolean;
  citations: string[];
  asks_question: boolean;
  question_id?: string;
  booking_slot_id?: string | null;
  booking_slot_index?: number | null;
  lead_fields?: Record<string, string>;
  intent?: string;
  confidence?: number;
}

export interface ModelResult {
  turn: ModelTurn;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
  latencyMs: number;
}

export interface Msg {
  role: 'parent' | 'agent';
  text: string;
  ts: string;
  lang?: Lang;
}

export interface Conversation {
  id: string;
  phone: string;
  parentName?: string;
  language: Lang;
  stage: 'new' | 'qualifying' | 'booked' | 'escalated' | 'closed';
  turn: number;
  questionsAsked: number;
  answers: Record<string, string>;
  messages: Msg[];
  escalations: Escalation[];
  followUps: FollowUp[];
  bookedSlotId?: string;
  bookedSlotLabel?: string;
  offeredSlotIds: string[];
  automationPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Escalation {
  rule: string;
  label: string;
  detail: string;
  at: string;
  turn: number;
}

export interface FollowUp {
  kind: '24h' | '72h';
  dueAt: string;
  sent: boolean;
  text?: string;
}

export interface Lead {
  id: string;
  conversationId: string;
  phone: string;
  name?: string;
  language: Lang;
  courseInterest?: string;
  answers: Record<string, string>;
  stage: Conversation['stage'];
  bookedSlotId?: string;
  bookedSlotLabel?: string;
  escalated: boolean;
  escalationRules: string[];
  turns: number;
  createdAt: string;
  updatedAt: string;
  source: string;
}

export interface LogEvent {
  ts: string;
  conversation_id: string;
  event: string;
  [key: string]: unknown;
}

export interface ModelContext {
  institute: Institute;
  conversation: Conversation;
  inbound: string;
  kb: KBEntry[];
  slots: Slot[];
  questionsLeft: number;
  history: Msg[];
}

export interface Model {
  name: string;
  label: string;
  next(ctx: ModelContext): Promise<ModelResult>;
}

export interface Store {
  saveConversation(c: Conversation): Promise<void>;
  saveLead(l: Lead): Promise<void>;
  getConversation(id: string): Promise<Conversation | null>;
  listConversations(): Promise<Conversation[]>;
  listLeads(): Promise<Lead[]>;
}
