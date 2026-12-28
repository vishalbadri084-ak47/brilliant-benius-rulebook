import fs from 'node:fs';
import { EnquiryDesk } from '../src/engine.ts';
import { GeminiModel } from '../src/models.ts';
import type { Institute } from '../src/types.ts';

const root = new URL('..', import.meta.url).pathname;
const apiKey = fs.readFileSync(process.env.GEMINI_KEY_FILE || '', 'utf8').trim();
const institute: Institute = JSON.parse(fs.readFileSync(root + 'fixture/institute.json', 'utf8'));
const fixture = JSON.parse(fs.readFileSync(root + 'fixture/conversations.json', 'utf8'));
const ids = (process.argv.find((a: string) => a.startsWith('--ids=')) || '').slice(6).split(',');
const gem = new GeminiModel(apiKey, 'gemini-2.5-flash');
const logging = {
  name: 'probe',
  label: 'probe',
  next: async (ctx: any) => {
    try {
      const r = await gem.next(ctx);
      console.log('  ok grounded=' + r.turn.grounded + ' cites=' + JSON.stringify(r.turn.citations) + ' ms=' + r.latencyMs + ' tok=' + r.completionTokens);
      return r;
    } catch (e) {
      console.log('  MODEL ERROR: ' + String(e).slice(0, 500));
      throw e;
    }
  }
};
for (const id of ids) {
  const script = fixture.scripts.find((s: any) => s.id === id);
  if (!script) continue;
  console.log('== ' + id);
  const desk = new EnquiryDesk({ institute, model: logging as any, clock: () => new Date('2026-12-18T23:04:00'), source: 'probe' });
  const conv = desk.newConversation(script.phone, id);
  for (const step of script.steps) {
    const res = await desk.handleInbound(conv.id, step.parent);
    console.log('  blocked=' + (res.blocked || '-') + ' stage=' + conv.stage + ' reply=' + String(res.reply).slice(0, 90).replace(/\n/g, ' '));
  }
}
