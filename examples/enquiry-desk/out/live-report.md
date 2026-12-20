# Live model run: Gemini against the same 16 conversations

Model `gemini-2.5-flash`, run on 18 Dec 2026 through the free tier. 16 conversations, 31 parent messages, same engine and same guardrails as the fixture.

| Conversation | Fixture expected | Live result | Callback booked | Escalated |
| --- | --- | --- | --- | --- |
| NEET, 11 pm, English, books a callback | booked | booked | Sat 19 Dec, 10:00 am | - |
| NEET, late night, Telugu, books a callback | booked | booked | Sat 19 Dec, 11:30 am | - |
| JEE, Hindi, no booking, gets two follow-ups | closed | escalated | - | out_of_scope |
| IELTS, Hinglish, books a callback | booked | booked | Sat 19 Dec, 4:00 pm | - |
| Asks for a fee discount, escalates on the first message | escalated | escalated | - | fee_concession |
| Refund request, escalates | escalated | escalated | - | refund |
| Scholarship question, escalates | escalated | escalated | - | scholarship |
| Asks to block a seat, escalates | escalated | escalated | - | seat_commitment |
| Complaint about a missed callback, escalates | escalated | escalated | - | complaint |
| Asks for a person, escalates | escalated | escalated | - | human_requested |
| Asks for a success rate, model says it cannot answer, escalates | escalated | escalated | - | out_of_scope |
| Model invents a fee, the policy layer catches it | escalated | qualifying | - | - |
| Model cites a course that does not exist, escalates | escalated | qualifying | - | - |
| Model books a time that is not on offer, escalates | escalated | qualifying | - | - |
| Model keeps asking questions, the three-question limit stops it | closed | escalated | - | model_error |
| One message then silence, two follow-ups then closed | closed | qualifying | - | - |

- 3 callbacks booked, 9 escalated, 24 successful model calls.
- Reply latency: 4414 ms median, 5044 ms at the 95th percentile, 5918 ms max.
- Two rows need a note. In the first row the model booked 10:00 am when the parent had picked slot 2: that is the slot-number defect in item 4 below, since fixed and re-verified (the same conversation then booked the 11:30 am slot it had offered). The question_spam row hit a 503 on its last turn; the engine escalated instead of guessing.

## What the live model changed

- Wording: every reply was rewritten. It opens with a greeting, answers in the parent's language, and asks its own qualifying question (the student's name, or when they want to start) instead of the fixture's scripted one.
- Behaviour: it declined a Sunday 8 pm booking and offered the real slots; it refused a December crash course that does not exist; it quoted the right NEET Repeater fee; it asked a student's name before a callback.
- Guardrails: the six text rules fired exactly as in the fixture. None of the four answer checks (ungrounded, fake citation, fee not published, booking outside slots) fired, because the real model did not make those mistakes. They are a safety net, not a daily event.

## What the live run exposed, and what changed because of it

1. **Telugu escalated on the first message.** Keyword retrieval matched nothing in Telugu script, so the model was handed an empty knowledge base and correctly said it could not answer. Fixed: the model now receives the whole knowledge base (17 entries, small enough); retrieval is logged as a citation hint only. The Telugu conversation then answered and booked.
2. **The knowledge base was quoted to a parent.** Asked about a success rate, the model repeated the policy entry word for word, including "to the agent". Fixed: those four policy entries are now written as parent-facing sentences, and the prompt forbids quoting an entry verbatim.
3. **That fix over-escalated.** A request for a time that was not on offer started escalating. Fixed: routing to the counsellor is now limited to four named topics, and the prompt says an unavailable time is not an escalation.
4. **The booking could land on the wrong time.** The model returned a slot number from its own list, and the engine resolved it against its own list. On "2 please" it booked 10:00 am, which was slot 1. Fixed: the model now returns the slot id and the engine books by id. Re-run: "2 please" booked the 11:30 am slot the model had offered.
5. **The free tier throttles a burst.** Two conversations hit 503 and 429 in the first run. The engine escalated each one to the counsellor and never sent a half reply. Space calls by a few seconds, or use the paid tier, for a demo.

