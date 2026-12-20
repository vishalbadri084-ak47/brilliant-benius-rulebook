import { amountsIn } from '../../../src/rulebook/index.ts';
import type { Institute, KBEntry } from './types.ts';

const STOP = new Set([
  'the', 'a', 'an', 'is', 'are', 'for', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'my',
  'me', 'i', 'we', 'you', 'your', 'what', 'how', 'much', 'many', 'can', 'do', 'does',
  'please', 'sir', 'madam', 'hi', 'hello', 'hai', 'ka', 'ki', 'kya', 'chey', 'undhi'
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u0900-\u097F\u0C00-\u0C7F]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Build the knowledge base the agent is allowed to answer from. */
export function buildKB(institute: Institute): KBEntry[] {
  const entries: KBEntry[] = [];
  for (const c of institute.courses) {
    const text =
      `${c.name}. Duration ${c.duration}. Fee ${c.fee}` +
      (c.feePerYear ? ` (${c.feePerYear})` : '') +
      `. Batches: ${c.batches.join('; ')}. Batch size ${c.seats} students. ` +
      `The fee includes ${c.includes.join(', ')}. Who can join: ${c.eligibility}.`;
    entries.push({
      id: `course.${c.id}`,
      title: c.name,
      text,
      keywords: tokenize(c.name + ' ' + c.eligibility),
      money: amountsIn(text)
    });
  }
  for (const p of institute.policies) {
    entries.push({
      id: `policy.${p.id}`,
      title: p.title,
      text: p.text,
      keywords: Array.from(new Set([...p.keywords.map((k) => k.toLowerCase()), ...tokenize(p.title)])),
      money: amountsIn(p.text)
    });
  }
  entries.push({
    id: 'office.counsellor',
    title: `Admissions counsellor: ${institute.counsellor.name}`,
    text: `${institute.counsellor.name} handles admissions and callbacks. Callbacks are ${institute.counsellor.slots.durationMin} minutes long.`,
    keywords: ['counsellor', 'counselor', 'admission', 'callback', 'lakshmi'],
    money: []
  });
  return entries;
}

export function kbById(kb: KBEntry[], id: string): KBEntry | undefined {
  return kb.find((e) => e.id === id);
}

/** Deterministic keyword search: no embeddings, no network, same result every run. */
export function searchKB(kb: KBEntry[], query: string, limit = 3, context = ''): KBEntry[] {
  const q = tokenize(query);
  const ctx = tokenize(context).slice(0, 24);
  const qLower = query.toLowerCase();
  const scored = kb.map((entry) => {
    let score = 0;
    for (const kw of entry.keywords) {
      if (!kw) continue;
      if (qLower.includes(kw)) score += kw.length > 4 ? 3 : 2;
    }
    for (const t of q) {
      if (entry.keywords.includes(t)) score += 3;
      else if (entry.text.toLowerCase().includes(t)) score += 1;
    }
    // conversation context: what the parent already told us still counts, so a
    // short reply like "2 please" stays anchored to the course being discussed.
    for (const t of ctx) {
      if (entry.keywords.includes(t)) score += 1;
    }
    return { entry, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, limit)
    .map((s) => s.entry);
}

/** Every money figure the institute has published to the agent. */
export function allowedMoney(kb: KBEntry[]): Set<string> {
  const s = new Set<string>();
  for (const e of kb) for (const m of e.money) s.add(m);
  return s;
}
