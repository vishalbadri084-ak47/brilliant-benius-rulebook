import type { LogEvent, Lead } from './types.ts';

const CSV_COLUMNS = ['ts', 'conversation_id', 'event', 'model', 'latency_ms', 'prompt_tokens', 'completion_tokens', 'detail'];

function csvCell(v: unknown): string {
  if (v === undefined || v === null) return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function eventsToCSV(events: LogEvent[]): string {
  const rows = [CSV_COLUMNS.join(',')];
  for (const e of events) {
    const known: Record<string, unknown> = {};
    for (const k of CSV_COLUMNS) known[k] = e[k];
    const rest: Record<string, unknown> = {};
    for (const k of Object.keys(e)) if (!CSV_COLUMNS.includes(k)) rest[k] = e[k];
    known.detail = Object.keys(rest).length ? rest : e.detail;
    rows.push(CSV_COLUMNS.map((c) => csvCell(known[c])).join(','));
  }
  return rows.join('\n') + '\n';
}

export function eventsToJSONL(events: LogEvent[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + '\n';
}

export function leadsToCSV(leads: Lead[]): string {
  const cols = [
    'id', 'conversation_id', 'phone', 'name', 'language', 'course_interest', 'stage',
    'booked_slot', 'escalated', 'escalation_rules', 'turns', 'created_at', 'updated_at', 'source'
  ];
  const rows = [cols.join(',')];
  for (const l of leads) {
    const flat: Record<string, unknown> = {
      id: l.id,
      conversation_id: l.conversationId,
      phone: l.phone,
      name: l.name || '',
      language: l.language,
      course_interest: l.courseInterest || '',
      stage: l.stage,
      booked_slot: l.bookedSlotLabel || '',
      escalated: l.escalated,
      escalation_rules: l.escalationRules.join(' '),
      turns: l.turns,
      created_at: l.createdAt,
      updated_at: l.updatedAt,
      source: l.source
    };
    rows.push(cols.map((c) => csvCell(flat[c])).join(','));
  }
  return rows.join('\n') + '\n';
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[idx]);
}
