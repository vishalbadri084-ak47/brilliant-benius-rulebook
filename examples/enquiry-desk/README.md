# The Enquiry Desk: a worked example

This is the agent the [guardrail layer](../../src/rulebook) was extracted from, kept whole so you can watch the layer do its job in a real turn loop.

A coaching institute's WhatsApp, answered when nobody is at the desk: a parent messages at 11 pm, gets a reply in their own language within a minute from the institute's own course and fee list, is asked at most three qualifying questions, and is offered a real callback slot with a real counsellor. The lead is written with the transcript. Follow-ups go out once at 24 hours and once at 72, then stop. In the morning the counsellor gets a digest of new leads, booked callbacks, and the questions the agent could not answer.

Everything here is synthetic. `Sample Academy, Ameerpet` is invented, every phone number is fake (`+91 90000 000xx`), and the parents are scripted. Nothing in this folder has touched a real parent, a real institute or the live site.

## Run it

From the repository root:

```bash
node examples/enquiry-desk/test/run.ts
```

or `npm run test:example`. Node 22.18+, no install, no key, no network. It writes `out/` and exits non-zero on a failed check.

## What runs today

| Piece | State |
| --- | --- |
| The agent (turn loop, guardrails, booking, follow-ups, digest) | Built, tested, runs |
| Fixture: 16 synthetic conversations, 31 parent messages | Built, all checks pass |
| Event log with CSV and JSON export | Built, 230 events in the fixture run |
| Judge simulator (published web page) | Live: https://files.instinct.com/2jse4scpfcm4-enquiry-desk-answering-a-parent-at |
| Live Gemini call (`GeminiModel`) | **Run** on 18 Dec against all 16 conversations: see `out/live-report.md` |
| Cloudflare Worker (`deploy/worker.ts`) | Written and typechecked, **not deployed** |
| WhatsApp webhook | Written, **never run**: needs a Meta-verified number |
| Google Sheet lead store (`deploy/apps-script.gs`) | Written, **never run** |

## How it decides

The model writes words. The code makes decisions. The layer itself is `../../src/rulebook`, tested on its own in `../../test/rulebook.test.ts`; this example only supplies the knowledge base, the slots and the words.

1. **The handoff rules run first**, on the raw text, before the model is called. A match sends one holding reply and silences the agent for that conversation. No prompt can talk it past them.
2. **Retrieval** picks knowledge-base entries by keyword as a citation hint. The model is given the whole knowledge base, because it is small and keyword matching fails on Telugu and Hindi script.
3. **The model** returns a structured turn: reply, language, citations, whether it is grounded, which qualifying question it is asking, and which slot it wants to book.
4. **The guardrail layer checks the turn** before anything is sent: ungrounded, invented citation, an amount that is not on the published fee list, a booking outside the offered slots, a fourth question. Only then is the reply sent, the lead saved and the follow-ups scheduled.

Every step writes an event: `inbound`, `handoff_rule_matched`, `kb_search`, `model_call` (with latency and tokens), `policy_block`, `policy_override`, `escalation`, `booking_confirmed`, `lead_saved`, `outbound`, `followup_sent`.

## The live model

`live/run.mts` runs the same engine against the real Gemini model, reading the key from a file named by `GEMINI_KEY_FILE` (never printed) and resuming across calls. On 18 Dec 2026, `gemini-2.5-flash` on the free tier ran all 16 conversations: 3 callbacks booked, 9 escalations, reply latency 4.4 s median and 5.0 s at the 95th percentile.

The live run found four things the fixture could not, all now fixed:

1. Keyword retrieval matched nothing in Telugu script, so every Telugu message escalated. The model now receives the whole knowledge base; retrieval is a logged citation hint only.
2. The model quoted a policy entry word for word to a parent, including the words "to the agent". Those entries are now written as parent-facing sentences, and the prompt forbids quoting an entry.
3. Booking used a slot number from the model's own list, so "2 please" booked the wrong time. The model now returns the slot id and the engine books by id.
4. The free tier throttles a burst (503 and 429). The engine escalated each failure to the counsellor and never sent a half reply; space calls by a few seconds for a demo.

## The simulator

A published page with the same engine behind it, in two modes:

- **Scripted**: replay the fixture's 16 conversations, with the tool calls, lead record and event log beside the chat.
- **Type your own**: an offline rule stand-in answers from the knowledge base, so the guardrails can be exercised without a model key. The live agent uses Gemini; the wording differs, the rules do not.

It also shows the counsellor's digest across every conversation played in the session.

## Layout

```
src/engine.ts      the agent: turn loop, booking, follow-ups, digest
src/kb.ts          knowledge base build, keyword search, money extraction
src/models.ts      Gemini client + prompt, replay model, offline rule stand-in
src/log.ts         event log, CSV/JSON export, percentiles
src/types.ts       shared types
fixture/           synthetic institute and 16 scripted conversations
test/run.ts        the fixture run and its checks
live/              the live Gemini run and a single-conversation probe
deploy/            Cloudflare Worker, wrangler config, Google Sheet Apps Script
out/               output of the fixture run and of the live run
```

## Deploying (not done yet)

1. `wrangler kv namespace create STATE`, put the id in `deploy/wrangler.toml`.
2. `wrangler secret put GEMINI_API_KEY` (free key from AI Studio), then `wrangler deploy`.
3. Set `ALLOWED_ORIGIN` to the simulator page so `/api/sim` can call the live agent.
4. WhatsApp: Meta business verification, a WhatsApp Business number, then set `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` and point the app's webhook at `/webhook`. The webhook verifies Meta's `X-Hub-Signature-256` before it reads a message.
5. Optional: deploy `deploy/apps-script.gs` as a web app and set `SHEET_WEBHOOK` for the Sheet.

## Known limits

- Retrieval is keyword-based, not embeddings. It is deterministic and cheap; it misses synonyms.
- The fee check is a heuristic: every currency-marked amount must be on the fee list, plus bare numbers in a sentence about fees. It errs towards escalating.
- One booking per conversation, and no rescheduling yet.
- Worker state is KV: eventually consistent, and each request rewrites the conversation it touched. Fine for a pilot, not for thousands of conversations a day.
- No rate limiting or abuse handling on the webhook yet.
- The lead record keeps the phone number and the transcript; there is no retention policy yet.
