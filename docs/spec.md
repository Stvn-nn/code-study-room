# CodeStudy Room specification and evidence

The layout is in [ARCHITECTURE.md](../ARCHITECTURE.md). This page lists what was added to the first version of it, the decisions behind the product, and the evidence for each requirement. Message and component details are in [contracts.md](contracts.md).

## Additions to the architecture

| Path | Purpose | Owner |
| --- | --- | --- |
| `package.json`, `package-lock.json`, `eslint.config.js`, `vitest.config.js`, `playwright.config.js` | Workspaces, one lockfile, tooling | Orchestrator |
| `shared/` | Schemas, limits, timings, errors, unit format and starter programs used by both sides | Orchestrator |
| `tests/` | Fixtures, contract tests, fake sandbox, browser suite | Orchestrator |
| `docs/units/src/` | Authored exercises. `docs/units/*.json` is generated from them. | Orchestrator |
| `client/src/core/materialsClient.js`, `draftArchive.js`, `monacoTheme.js` | Upload requests, private drafts, editor theme | Frontend Core |
| `client/src/Icon.jsx` | Shared line icons | Orchestrator |
| `client/src/features/RemoveParticipants.jsx`, `RoomSettings.jsx` | Removal and room settings dialogs | Features |
| `client/src/features/ParticipantRoster.jsx`, `SessionBuilder.jsx`, `StudyUpload.jsx`, `MaterialReview.jsx` | Presence, session options, uploads | Features |
| `client/src/core/browserRunner.js`, `pythonRunner.js`, `pythonCase.js`, `javascriptRunner.js`, `nodeProgram.js` | Running Python and JavaScript in the learner's browser | Frontend Core |
| `render.yaml` | Free hosting setup | Orchestrator |
| `server/src/sessionEngine.js`, `server/src/materials/` | Session rules, uploads, AI variations, validation | Backend |

## Approved decisions

1. The planning files and the study kit, the demo this app grew from, were removed from the repository on 23 December 2026. They are still in its history.
2. All 132 exercises are written as judged exercises with examples, private tests, a reference program and known-bug evidence.
3. Each participant has one frozen submission per round. They may keep running code.
4. Drafts never leave the browser for safekeeping. On a class submission, anyone who does not answer is marked unavailable and may submit late.
5. Rooms live in memory for up to four hours in one server process. A restart ends them.
6. The host's own browser reads uploaded files. Approved on 23 December 2026. It replaces the reader on the server, which needed Python packages with an unsuitable license (PyMuPDF, AGPL or commercial) and kept uploads off online. The server gets only pages and questions, and uploads are on unless `UPLOADS_ENABLED=false`.
7. Python and JavaScript run in the learner's own browser, because students and their host cannot pay for a sandbox. Approved on 22 December 2026. It replaces the earlier rule that all code runs in a hosted sandbox and that private test inputs never reach a browser. The server still compares results and diagnoses, and learner code still never runs on the app host. Java, C, C++ and C# need a Judge0-compatible sandbox, and without one the app says they cannot run. TypeScript, Go, Ruby, PHP, Kotlin, Swift and Rust can be written, submitted and compared, and never run.
8. The Apple-blue design replaces the Capri tokens, the pill buttons and the right-hand column. Approved on 23 December 2026.
9. The host can remove people. Removal is not a ban, and earlier submissions stay. Approved on 23 December 2026.
10. Tailwind v4 replaces plain CSS, as the project rule requires. Only approved tokens are exposed.

## Requirements

Status is one of: verified, verified with fixtures, blocked. Evidence names the test that proves it.

<!-- evidence:start -->
| # | Requirement | Owner | Acceptance test | Status |
| --- | --- | --- | --- | --- |
| 1 | Closed tokens match [design.md](design.md) and nothing else is authored | Features | `tests/contract/tokens.test.js`, `npm run lint` | verified |
| 2 | 33 units, 132 distinct judged exercises, known bugs mapped to invariants | Orchestrator | `npm run units:check`, `tests/contract/content.test.js` | verified |
| 3 | Only the public projection of an exercise leaves the server | Backend | `shared/test/units.test.js`, `server/src/index.test.js` | verified |
| 4 | Solo practice in two languages | All | `tests/e2e/solo.spec.js` | verified with fixtures: Python and JavaScript ran through the fake sandbox |
| 5 | Join by code and by a decoded QR link, without credentials in the link | All | `tests/e2e/rooms.spec.js` | verified |
| 6 | One roster drives the count and the names through drop, reconnect, duplicate tabs and leave | Backend, Core | `server/src/roomGateway.test.js`, `tests/e2e/rooms.spec.js` | verified |
| 7 | Individual submission, frozen and deduplicated | Backend, Core | `server/src/submissionStore.test.js`, `tests/e2e/submission.spec.js` | verified |
| 8 | Host-only class submission with retries, deadline, duplicates and a missing client | Backend, Core | `server/src/roomGateway.test.js`, `tests/e2e/submission.spec.js` | verified |
| 9 | Peer comparison only after submitting, same room and round, read-only | Backend, Core | `server/src/submissionStore.test.js`, `tests/e2e/submission.spec.js` | verified |
| 10 | No message before submission contains another person's source | All | `tests/e2e/submission.spec.js` | verified |
| 11 | Diagnosis from real evidence, then hint, concept, repair | Backend, Features | `server/src/feedbackEngine.test.js`, `tests/e2e/solo.spec.js` | verified with fixtures: fake sandbox |
| 12 | Sandbox outages are separate from learner difficulty | Backend | `server/src/codeRunner.test.js`, `tests/e2e/solo.spec.js` | verified with fixtures: fake sandbox |
| 13 | The host's level change replaces the exercise for everyone at once | All | `tests/e2e/session.spec.js` | verified |
| 14 | Drafts survive level changes, reloads and are restored as a copy | Core | `client/src/core/draftArchive.test.js`, `tests/e2e/session.spec.js` | verified |
| 15 | Upload, review, prepare four levels and share only approved text | All | `client/src/core/reader/documentReader.test.js`, `server/src/materials/*.test.js`, `tests/e2e/uploads.spec.js`, `tests/e2e/files.spec.js` | verified with test documents and the real reading engines, in Chromium |
| 16 | AI review and variations need consent and fail closed | Backend | `server/src/materials/problemGenerator.test.js` | verified with fixtures: scripted AI replies |
| 17 | Tracing, debugging, concept, challenge and mock exam formats | Backend, Core | `server/src/sessionEngine.test.js`, `tests/e2e/session.spec.js` | verified with fixtures: fake sandbox |
| 18 | Works at 390, 768 and 1440px, 200% zoom, keyboard only and reduced motion | Core, Features | `tests/e2e/design.spec.js` | verified in Chromium only |
| 19 | Live execution in the six languages a sandbox can run on a real sandbox | Backend | Manual run with credentials | blocked: no sandbox credentials |
| 20 | Live AI review and generation | Backend | Manual run with credentials | blocked: no API key |
| 21 | Python and JavaScript run in the learner's browser, with the server judging, no sandbox, no network for the program and endless loops stopped | Core, Backend | `tests/e2e/browser-run.spec.js`, `client/src/core/*Runner.test.js`, `server/src/roomGateway.test.js` | verified in Chromium. Also tried by hand-written script in Firefox and WebKit. |
| 22 | Free hosting from `render.yaml` | Orchestrator | Manual deployment | blocked: not deployed yet. Its start command was rehearsed on one computer behind HTTPS. |
| 23 | The host removes one or several people, who lose access in every tab and cannot come back without joining again | Backend, Core | `server/src/roomGateway.test.js`, `tests/e2e/removal.spec.js` | verified in Chromium, with real sockets and several browsers |
| 24 | The removal dialog stays open through every removal, failure and change of the list | Features | `client/src/features/RemoveParticipants.test.jsx`, `tests/e2e/removal.spec.js` | verified in Chromium |
| 25 | Three names, then More (N) and Show less, from the same roster | Features | `client/src/features/ParticipantRoster.test.jsx`, `tests/e2e/removal.spec.js` | verified in Chromium, up to 25 people |
| 26 | Apple-blue lobby, two-column workspace and room settings | Core, Features | `tests/e2e/design.spec.js` | verified in Chromium only |
<!-- evidence:end -->

## Verification record

### Apple-blue design and participant removal, 23 December 2026

The four commits below were exported to an empty folder, installed with `npm ci`, and checked with `bash scripts/verify.sh`. Everything passed: 1,267 tests in 48 files with none skipped, 36 browser tests, and all other stages.

| Branch | Commit |
| --- | --- |
| `csr/room-foundation` | `1be3a21b6633f44c2bdc97d737748a737bacf865` |
| `csr/room-backend` | `f6b2a19d93dcd26f394ae0a59380c0244036dc85` |
| `csr/room-core` | `fa25ea81640231672ee8a0fceb1b757b02daa8d7` |
| `csr/room-features` | `9921c58c567bb9481d1934d30ae0c0018861e68e` |

The three specialist branches start at `6b2aa52a425494572f001b7fc6c433c7e5b28b14`. Screenshots at 390, 768 and 1440px and at 200% zoom were compared with the mockups by eye. Firefox, Safari, real phones and screen readers were not tried with this design.

### Browser runs, 22 December 2026

Commit `881fcf6b758ff5a65e8371b3bdb25eb56c707a9f` on `csr/browser-run` was exported to an empty folder, installed with `npm ci`, and checked with `bash scripts/verify.sh`. Everything passed: 1,048 tests in 45 files with none skipped, 28 browser tests, and all other stages.

Checked once more, outside the suite:

- All 132 reference programs and every known bug, 2,565 program runs, gave the recorded outputs in the browser version of Python.
- In Firefox and WebKit (the engine of Safari), on this Windows computer: passing programs, error lines, endless loops and refused network requests, in both languages.
- The start command from `render.yaml`, behind a local HTTPS address: the QR code led to the join link, a phone-sized browser joined by it, 38 more people joined at the same moment, the host saw 40 active, and Run worked.

### First build, 22 December 2026

The committed trees of all four branches were exported to an empty folder outside Git, installed with `npm ci`, and checked with `bash scripts/verify.sh`. Everything passed.

| Stage | Result |
| --- | --- |
| Lint and token check | 0 problems |
| Exercises | 33 units, 132 exercises, 2,565 program runs, 0 problems |
| Unit, component and contract tests | 855 passed in 41 files, none skipped |
| Production build and server start | Passed |
| Study kit tests, unchanged | 10 Node tests and 5 Python tests passed |
| Browser suite, Chromium | 23 passed |

| Branch | Commit |
| --- | --- |
| `csr/core` | `4b8c09e88c6ee113422a8aed6569bf964fcd23ff` |
| `csr/backend` | `f3f13327a530260b26bd9ff21cdb7af4b70f33a9` |
| `csr/features` | `ff30900620d1c7fdf870a13eaa9be3648daef24e` |

All branches start at `7f893b6430ae67d3409fe3d4cf0508af4e35bbfa`. The screenshots from the browser suite were also reviewed by eye at 390, 768 and 1440px and at 200% zoom.

**What the fake sandbox proves.** `tests/fakes/judge0.mjs` really runs Python and JavaScript. For Java, C, C++ and C# it returns prepared answers, so it proves how results are handled, not that those languages run. The starter programs for Java, C and C++ were compiled and run separately for every input shape in use. The C# starters have not been compiled.

## Known limits

- Removal is not a ban. Someone who still has the room code can join again, so the host makes a new code first to keep them out.
- Rooms, submissions and uploads live in the memory of one server process. A restart ends them.
- Reading the first file downloads about 7 to 11 MB, depending on its type. The browser keeps it after that. An older phone may run out of memory on a long scan.
- Text recognition knows English only and can mistake symbols, such as 0 and O. Handwriting is not supported. Every recognized question is flagged for the host.
- Code is never translated. For a file in a language nobody can type here, the host chooses the language for answers and edits the question.
- After a reload, a question cannot be read again from its page until the host adds the file again.
- The redesigned menus need Chrome or Edge 135, or Safari 27. Other browsers show their own plain menus, which work the same.
- Preparing four AI variations can take minutes in one request, so a proxy in front of the server needs a long timeout.
- Rules in an uploaded question are found by text patterns. The host should check the Restrictions field before sharing.
- If the connection drops before the editor has loaded, a plain text box appears until the page is reloaded.
- Real phones and tablets, Safari on a device and screen readers have not been tried. The full browser suite runs only in Chromium.
- With browser runs, a learner who inspects the traffic can see the inputs of private cases, and could report made-up output for their own program.
- The first Python run downloads about 6.4 MB. The browser keeps it after that.
- In Safari, a JavaScript syntax error shows its message without a line number.
- In the browser, JavaScript `import` statements, top-level `await` and Python threads do not work.
- A program that is still running after 3 seconds on one case is stopped.
- The free Render plan sleeps after 15 minutes without visitors and may restart at any time, which ends open rooms.
