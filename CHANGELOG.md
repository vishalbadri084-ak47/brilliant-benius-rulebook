# Changelog

Notable changes to Rulebook. Versions follow semver; before 1.0, a minor version may change behaviour.

## Unreleased

- **A bare two-digit amount in a sentence about fees used to pass.** `The fee is 50 for one month.` is now checked against the published list. Two-digit dates, times, class numbers and counts are still ignored.
- A `publish` workflow that publishes over npm trusted publishing (OIDC) and stores no token. It is inert until the package's Trusted Publisher is configured on npmjs.com, which npm only offers after the package exists. The workflow file explains the three values to enter.

## v0.2.0 — 2026-12-28

The maintainer release. The layer is stricter about citations, the type check runs in CI, and the package is shaped so it can be installed rather than cloned.

### Fixed

- **An invented citation beside a real one used to pass.** The check asked whether *any* citation was in the knowledge base; it now holds the reply when *any* citation is not. A reply citing `course.neet-repeater` and `course.crash` is a handoff, which is what `invalid_citation` always said it meant.
- **A handoff rule written with the `/g` flag could miss the second message.** `matchHandoff` resets `lastIndex` before every match, so a stateful regex cannot skip a message it should catch. The built-in rules never used `/g`; this only affected rules passed in by a caller.
- **`npm run typecheck` failed on a clean clone.** It needed `typescript` and `@types/node`, which were not declared. Both are dev dependencies now, and `tsconfig.json` sets `"types": ["node"]`.
- **`strict` is on.** Two untyped parameters in `examples/enquiry-desk/live/` were the only thing standing in the way.

### Added

- `main`, `types` and `exports` in `package.json` point at `dist/`, so the layer can be imported as `brilliant-benius-rulebook` instead of by file path.
- A `typecheck` job in CI beside the test job. The test job still installs nothing.
- A build (`npm run build`): `tsc` emits `dist/*.js` and `dist/*.d.ts`, and a small script rewrites the `.ts` import specifiers in the declarations so a TypeScript consumer can resolve them. `prepublishOnly` runs the tests, the type check and the build.
- A `prepare` script, so the package can be installed straight from GitHub today: `npm install github:vishalbadri084-ak47/brilliant-benius-rulebook` builds `dist/` on install.
- `CONTRIBUTING.md`, two issue templates (a wrong verdict, a missing handoff topic), and this changelog.
- Two tests: one invented citation beside a real one, and a `/g` rule matched twice in a row.

### Unchanged

- No dependencies in the layer. `src/rulebook` is still six files and about 300 lines, with no I/O.
- The example, the fixture output committed in `examples/enquiry-desk/out/`, and the 35 original tests.

### Known limits

- Not published to npm yet. Installing from GitHub works; nothing has been pushed to a registry.
- Node 22.18 or newer to run the tests in a clone, since they run the TypeScript directly. A consumer installs the compiled `dist/` and does not need that.

## v0.1.0 — 2026-12-20

First release: the guardrail layer, its tests, and the worked example.

- `src/rulebook`: six handoff topics checked before the model runs, five answer checks after it. No dependencies, no I/O.
- 35 tests on the layer alone, plus the 16-conversation fixture. All offline, no key, no network.
- The Enquiry Desk example: engine, fixture, event log, Cloudflare Worker, and the report from the live Gemini run.
- `enquiry-desk-demo.mp4`: the 108-second walkthrough, including the moment a wrong fee is blocked.

Everything in this repository is synthetic. No real parent, no real institute and no WhatsApp number has been near it.
