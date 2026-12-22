# CodeStudy Room specification and evidence

The layout in [ARCHITECTURE.md](../ARCHITECTURE.md) is unchanged. This page lists what was added to it, the decisions behind the product, and the evidence for each requirement. Message and component details are in [contracts.md](contracts.md).

## Additions to the architecture

| Path | Purpose | Owner |
| --- | --- | --- |
| `package.json`, `package-lock.json`, `eslint.config.js`, `vitest.config.js`, `playwright.config.js` | Workspaces, one lockfile, tooling | Orchestrator |
| `shared/` | Schemas, limits, timings, errors, unit format and starter programs used by both sides | Orchestrator |
| `tests/` | Fixtures, contract tests, fake sandbox, browser suite | Orchestrator |
| `docs/units/src/` | Authored exercises. `docs/units/*.json` is generated from them. | Orchestrator |
| `study-kit/` | Read-only reference. Its tests run unchanged. | Orchestrator |
| `client/src/core/materialsClient.js`, `draftArchive.js`, `monacoTheme.js` | Upload requests, private drafts, editor theme | Frontend Core |
| `client/src/features/ParticipantRoster.jsx`, `SessionBuilder.jsx`, `StudyUpload.jsx`, `MaterialReview.jsx` | Presence, session options, uploads | Features |
| `server/src/sessionEngine.js`, `server/src/materials/` | Session rules, uploads, AI variations, validation | Backend |

## Approved decisions

1. The instruction files, agent definitions and study kit are committed on `csr/foundation`.
2. All 132 exercises are written as judged exercises with examples, private tests, a reference program and known-bug evidence.
3. Each participant has one frozen submission per round. They may keep running code.
4. Drafts never leave the browser for safekeeping. On a class submission, anyone who does not answer is marked unavailable and may submit late.
5. Rooms live in memory for up to four hours in one server process. A restart ends them.
6. Uploads are off in production until document workers are isolated and the PyMuPDF license (AGPL or commercial) is settled.
7. Execution uses a Judge0-compatible sandbox. Without credentials the app says that running code is unavailable.
8. Tailwind v4 replaces plain CSS, as the project rule requires. Only approved tokens are exposed.

## Requirements

Status is one of: planned, verified, verified with fixtures, blocked. Evidence names the test that proves it.

<!-- evidence:start -->
| # | Requirement | Owner | Acceptance test | Status |
| --- | --- | --- | --- | --- |
| 1 | Closed tokens match AGENTS.md and nothing else is authored | Features | `tests/contract/tokens.test.js`, `npm run lint` | planned |
| 2 | 33 units, 132 distinct judged exercises, known bugs mapped to invariants | Orchestrator | `npm run units:check`, `tests/contract/content.test.js` | planned |
| 3 | Only the public projection of an exercise leaves the server | Backend | `shared/test/units.test.js`, `server/src/index.test.js` | planned |
| 4 | Solo practice in two languages | All | `tests/e2e/solo.spec.js` | planned |
| 5 | Join by code and by a decoded QR link, without credentials in the link | All | `tests/e2e/rooms.spec.js` | planned |
| 6 | One roster drives the count and the names through drop, reconnect, duplicate tabs and leave | Backend, Core | `server/src/roomGateway.test.js`, `tests/e2e/rooms.spec.js` | planned |
| 7 | Individual submission, frozen and deduplicated | Backend, Core | `server/src/submissionStore.test.js`, `tests/e2e/submission.spec.js` | planned |
| 8 | Host-only class submission with retries, deadline, duplicates and a missing client | Backend, Core | `server/src/roomGateway.test.js`, `tests/e2e/submission.spec.js` | planned |
| 9 | Peer comparison only after submitting, same room and round, read-only | Backend, Core | `server/src/submissionStore.test.js`, `tests/e2e/submission.spec.js` | planned |
| 10 | No message before submission contains another person's source | All | `tests/e2e/submission.spec.js` | planned |
| 11 | Diagnosis from real evidence, then hint, concept, repair | Backend, Features | `server/src/feedbackEngine.test.js`, `tests/e2e/solo.spec.js` | planned |
| 12 | Sandbox outages are separate from learner difficulty | Backend | `server/src/codeRunner.test.js`, `tests/e2e/solo.spec.js` | planned |
| 13 | The host's level change replaces the exercise for everyone at once | All | `tests/e2e/session.spec.js` | planned |
| 14 | Drafts survive level changes, reloads and are restored as a copy | Core | `client/src/core/draftArchive.test.js`, `tests/e2e/session.spec.js` | planned |
| 15 | Upload, review, prepare four levels and share only approved text | Backend, Features | `server/src/materials/*.test.js`, `tests/e2e/uploads.spec.js` | planned |
| 16 | AI review and variations need consent and fail closed | Backend | `server/src/materials/problemGenerator.test.js` | planned |
| 17 | Tracing, debugging, concept, challenge and mock exam formats | Backend, Core | `server/src/sessionEngine.test.js`, `tests/e2e/session.spec.js` | planned |
| 18 | Works at 390, 768 and 1440px, 200% zoom, keyboard only and reduced motion | Core, Features | `tests/e2e/design.spec.js` | planned |
| 19 | Live execution in six languages on a real sandbox | Backend | Manual run with credentials | blocked: no sandbox credentials |
| 20 | Live AI review and generation | Backend | Manual run with credentials | blocked: no API key |
<!-- evidence:end -->
