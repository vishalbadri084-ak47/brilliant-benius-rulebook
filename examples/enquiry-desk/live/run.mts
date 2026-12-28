/**
 * Runs the real Gemini model against the fixture conversations.
 * The key is read from a file and never printed. Resumable: each call works
 * until its time budget runs out, then the next call continues.
 */
import fs from 'node:fs';
import { EnquiryDesk } from '../src/engine.ts';
import { GeminiModel } from '../src/models.ts';
import type { Institute } from '../src/types.ts';

const root = new URL('..', import.meta.url).pathname;
const arg = (name: string, fallback: string) => {
  const hit = process.argv.find((a: string) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const budget = Number(arg('budget', '95'));
const modelName = arg('model', 'gemini-2.5-flash');
const keyFile = process.env.GEMINI_KEY_FILE || '';
if (!keyFile) throw new Error('GEMINI_KEY_FILE is not set');
const apiKey = fs.readFileSync(keyFile, 'utf8').trim();

const institute: Institute = JSON.parse(fs.readFileSync(root + 'fixture/institute.json', 'utf8'));
const fixture = JSON.parse(fs.readFileSync(root + 'fixture/conversations.json', 'utf8'));
const progPath = root + 'out/live-progress.json';
let prog: any = fs.existsSync(progPath) ? JSON.parse(fs.readFileSync(progPath, 'utf8')) : null;
if (!prog || prog.model !== modelName) prog = { model: modelName, started: new Date().toISOString(), conversations: {} };

const save = () => fs.writeFileSync(progPath, JSON.stringify(prog, null, 2));
const started = Date.now();
let ran = 0;

for (const script of fixture.scripts) {
  const prev = prog.conversations[script.id];
  if (prev && prev.done) continue;
  if (Date.now() - started > budget * 1000) break;
  const desk = new EnquiryDesk({
    institute,
    model: new GeminiModel(apiKey, modelName),
    clock: () => new Date('2026-12-18T23:04:00'),
    source: 'live'
  });
  const conv = desk.newConversation(script.phone, script.id);
  const turns: any[] = [];
  let failed = false;
  for (const step of script.steps) {
    try {
      const res = await desk.handleInbound(conv.id, step.parent);
      const calls = desk.events.filter((e) => e.conversation_id === conv.id && e.event === 'model_call');
      const call: any = calls[calls.length - 1];
      turns.push({
        parent: step.parent,
        reply: res.reply,
        blocked: res.blocked || null,
        stage: res.conversation.stage,
        latency_ms: call ? call.latency_ms : null,
        prompt_tokens: call ? call.prompt_tokens : null,
        completion_tokens: call ? call.completion_tokens : null,
        grounded: call ? call.grounded : null,
        citations: call ? call.citations : null,
        question_id: call ? call.question_id : null
      });
      prog.conversations[script.id] = { done: false, turns };
      save();
    } catch (err) {
      failed = true;
      prog.conversations[script.id] = { done: false, error: String(err).slice(0, 300), turns };
      save();
      console.log('STOPPED at ' + script.id + ': ' + String(err).slice(0, 160));
      break;
    }
  }
  if (failed) break;
  prog.conversations[script.id] = {
    done: true,
    stage: conv.stage,
    escalations: conv.escalations.map((e) => e.rule),
    booked: conv.bookedSlotLabel || null,
    questions_asked: conv.questionsAsked,
    turns
  };
  save();
  ran += 1;
  await new Promise((r) => setTimeout(r, 2500));
}

const done = Object.values(prog.conversations).filter((c: any) => c.done).length;
const lat = Object.values(prog.conversations)
  .filter((c: any) => c.done)
  .flatMap((c: any) => c.turns.map((t: any) => t.latency_ms))
  .filter((n: any) => typeof n === 'number') as number[];
lat.sort((a, b) => a - b);
console.log(
  JSON.stringify(
    {
      model: modelName,
      conversations_done: done,
      of: fixture.scripts.length,
      ran_this_call: ran,
      seconds: Math.round((Date.now() - started) / 1000),
      p50_ms: lat.length ? lat[Math.floor(lat.length / 2)] : null,
      max_ms: lat.length ? lat[lat.length - 1] : null
    },
    null,
    1
  )
);
