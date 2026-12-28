# Contributing

Rulebook is a small layer with a narrow job: decide, in code, what a customer-facing AI agent may say. Contributions that keep it small and keep it honest are welcome.

## The most useful thing you can send

A case the layer gets wrong. Two things make it fixable in minutes:

1. The message, as the customer typed it. Keep the language, the spelling, the emoji.
2. What should have happened, and what happened instead.

If it is a reply that should have been held back, include the reply and the knowledge base it was checked against. If it is a message that should have gone to a person, say which topic it belongs to.

Open it as an issue. You do not need to know which file the fix belongs in.

## Running it

Tests, no install, no key, no network:

```bash
git clone https://github.com/vishalbadri084-ak47/brilliant-benius-rulebook
cd brilliant-benius-rulebook
npm test
```

The type check needs the dev dependencies once:

```bash
npm install
npm run typecheck
```

Node 22.18 or newer. The tests run on Node's own TypeScript support, so there is no build step and no `node_modules` in the test path.

## What the code is not allowed to grow

These are the rules the project is built on. A pull request that breaks one of them will be asked to change, however good the feature is.

- **No dependencies in `src/rulebook`.** It runs in Node, in a Cloudflare Worker and in a browser tab. That is why it has no dependencies, and it is worth more than any convenience.
- **No I/O in `src/rulebook`.** No network, no disk, no clock, no `console`. The layer takes a message or a proposal and returns a verdict. The caller does everything else.
- **No model in the decision.** The model never decides whether something is handed off. Rules match on raw text, before the model is called.
- **Err toward the human.** A rule that is slightly too eager is a small cost. A price that reaches a customer is not. When a check is ambiguous, hand off.
- **Synthetic data only.** Every name, fee and phone number in the example is invented. Never commit a real customer's message, a real phone number, or a key.

## Adding a handoff topic

A topic is one object in `src/rulebook/handoff.ts`, and the default rules are an example written for one Indian coaching institute, in English, Hindi, Telugu and Hinglish.

```ts
{
  id: 'delivery_date',                       // stable, snake_case, appears in the log
  label: 'Delivery date commitment',          // what the owner reads in the digest
  detail: 'Asks for a delivery date or promises one.',  // one sentence, plain
  re: /(when will .{0,20}(arrive|deliver)|delivery date)/iu
}
```

Three things to get right:

- **The regex runs on the raw message**, before any model sees it. Write it for how people actually type, including the languages your customers use. Keep the `i` and `u` flags. Avoid `/g` and `/y`.
- **A false positive is visible.** The conversation stops and a person has to take over. Test your pattern against the messages in `test/rulebook.test.ts` before adding it.
- **Add a test.** One real message per topic per language you claim to support, in the `inbound` table in `test/rulebook.test.ts`. A pattern nobody tested is a pattern that does not work.

If your topic is specific to your business, pass it in as `handoffRules` in the config instead of changing the defaults. The defaults are one institute's list, not a standard.

## Adding an answer check

Checks live in `src/rulebook/checks.ts` and run in a fixed order: grounding, citations, money, booking, question budget. If you add one:

- Put it where it belongs in that order and say why in a comment.
- Return a `TurnVerdict` through `handoff(reason)`, and add the reason to `HANDOFFS` with a label an owner would understand.
- Add a test that fails on the old code.

## What a pull request needs

- One change. A fix and a refactor in the same pull request is two pull requests.
- A test that fails without your change.
- `npm test` passing. `npm run typecheck` passing if you touched types.
- No new dependencies. If you think one is needed, open an issue first and say what it buys.
- The commit message says what changed and why, in the imperative: "Reset lastIndex before matching a rule", not "fixed bug".

Small pull requests get read quickly. Large ones sit.

## Reporting something exploitable

Do not open a public issue. Use the Security tab on the repository, then Report a vulnerability. See [SECURITY.md](SECURITY.md).
