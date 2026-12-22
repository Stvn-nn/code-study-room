# Shared contracts

Frozen at BASE. The code in `shared/src/` is authoritative for data shapes, limits, timings and errors. `client/src/App.jsx` is authoritative for how components are composed. This file covers behavior and accessible names. Only the orchestrator changes any of them, and every change is announced to all three owners.

## Identity and HTTP

- `POST /api/session` sets `csr_session`: random 256-bit value, `HttpOnly`, `SameSite=Strict`, `Path=/`, `Secure` in production. The server stores only its hash. The body is `{}` and the reply is `{ "ok": true }`. An existing valid cookie is kept.
- One session has at most one participant per room, so every tab of a browser is the same person.
- `GET /api/config` and `GET /api/catalog` need no session. Shapes: `ConfigSchema`, `CatalogSchema`.
- Every non-GET request and every WebSocket upgrade must carry an allowed `Origin`. The allowed origin is `PUBLIC_ORIGIN`. Outside production, any loopback host on any port is allowed too.
- Errors use `{ "error": { code, message, retryable } }` with status 400, 401, 403, 404, 409, 413, 429 or 503.
- Join links are `${PUBLIC_ORIGIN}/?join=CODE`. They never carry credentials.

Materials endpoints are for the room owner only and answer 403 to everyone else. All are under `/api/rooms/:roomId`.

| Method and path | Body | Reply |
| --- | --- | --- |
| `GET /materials` | | `MaterialsViewSchema` |
| `POST /materials?name=` | raw bytes | 202 `MaterialSchema` with status `queued` |
| `POST /materials/:id/reparse` | | 202 `MaterialSchema` |
| `DELETE /materials/:id`, `DELETE /materials` | | `{ "ok": true }`. Clearing also deletes draft packs and discards AI results in flight. |
| `GET /materials/:id/pages/:number` | | `image/jpeg` |
| `PATCH /items/:id` | `ItemPatchSchema` | `MaterialItemSchema` |
| `POST /items/:id/reparse` | | `MaterialItemSchema`, re-read from its own pages |
| `POST /items/:id/review` | `ConsentSchema` | `MaterialItemSchema` with an AI suggestion or an added reason |
| `POST /items/:id/packs` | `PreparePackSchema` | `PackSchema` |
| `PATCH /packs/:id` | `PackPatchSchema` | `PackSchema`. Editing a verified variant sets `checks` to `none`. |
| `POST /packs/:id/regenerate` | `{ level, consent, language }` | `PackSchema` with one variant replaced |

## WebSocket `/live`

The upgrade needs the session cookie. Without it the server answers 401. One JSON message per frame. `parseClientMessage` and `parseServerMessage` define every message.

- Each command gets exactly one `ack` or `nack` with its `requestId`. A repeated `requestId` from the same participant returns the first reply without running again (the last 512 are remembered).
- Checks run in this order: shape, rate limit, room membership, role, round, revision, then the command.
- `session.*` commands carry `baseRevision`. A mismatch is `STALE_REVISION`, and the server also sends the sender the current `round.changed`. The roster has its own revision, so joining never invalidates a host command.
- Commands for one room run one at a time in arrival order.
- `round.changed` is sent for every committed session change. The round ID changes only when the exercise or its task changes. Selecting the level already shown is accepted without a new round.
- Going back to an earlier level starts a new round.

**Presence.** The server sends `presence.ping` every 10 s and closes a connection silent for 25 s. A participant is `active` while any connection is live. With none, they are `reconnecting` for 60 s, then leave the roster but keep their identity until the room ends. `activeCount` counts `active` only and always equals the active entries in the list. An explicit leave removes them at once. If the owner leaves or drops, the room stays open and the owner keeps the role on return.

**Client connection.** Backoff is `random(0.5..1) * min(10 s, 0.5 s * 2^attempt)`. The status is `live` in a room only after `room.resume` returns a snapshot. Until then the roster shows as stale. Older roster and session revisions are ignored. A `requestId` is reused when the client repeats a command after a dropped connection.

**Editor lease.** One connection per participant holds the editor. The first gets it, `editor.claim` moves it, and it passes on when the holder disconnects. Submitting, running and `collect.reply` need the lease, otherwise `EDITOR_ELSEWHERE`. A tab without it shows the draft read-only with a button to edit here.

**Drafts.** Drafts stay in the browser and are never sent for safekeeping. Storage is `localStorage`, keyed by room, participant, round, exercise and language. Leaving clears them, and so does room expiry. Source reaches the server only through `execution.run`, `submission.submit` and `collect.reply`.

**Submission.** One frozen submission per participant and round. The first one committed wins, whichever way it arrives. Repeating the same `submissionId` returns the original. A different one gets `ALREADY_SUBMITTED`. Learners may keep running code afterward. An ended round still accepts an individual submission while the room is open, with origin `late`.

**Submit for everyone.** `owner.forceSubmit` starts one collection for the round. Repeating it while collecting returns the same collection. Eligible: every participant in the roster without a submission in that round, the owner included. Each gets `submission.collect` with a server-issued `submissionId` and answers at once from the live buffer, or from the archive if the round changed. An untouched starter counts as a buffer. Unanswered requests repeat at 2 s and 5 s and on reconnect. At 8 s the collection completes and anyone missing is `unavailable`. They may still submit, with origin `late`. People who join after the start are not included. A session change during a collection opens the new round at once and leaves the collection running. Accepted code is stored before any run is queued.

**Running.** `execution.run` without `stdin` checks examples and private tests. With `stdin` it is a custom run and is never judged. The ack is immediate and `execution.result` follows. Private cases expose only a label and whether they matched. `provider_error` never creates an attempt or counts as difficulty. For `trace` tasks the language is `Plain text`, and the answer is compared on the server without the sandbox. A result for an old round stays with that round.

**Running in the browser.** Languages in `config.runner.browser` run in the learner's own browser, so no paid service is needed. A sandbox language always runs in the sandbox, even if the browser could run it. `BROWSER_RUN=off` turns the browser off.

1. The client loads the language first (`run.preparing`), then sends `execution.run` with the source as usual. If loading does not work, nothing is sent and the action rejects with `RUNNER_UNAVAILABLE`.
2. The ack carries `inputs`: one text per case, in case order, or the custom input. No labels, expected outputs or case count beyond that. Every repeat of the same `runId` returns the same `inputs` until the run is finished.
3. The client runs the program once per input in a worker, then sends `execution.report` with raw facts for each case, in the same order. `stderr` looks like the text of a normal command line: Python tracebacks that name `main.py`, and for JavaScript a first line `main.js:LINE` followed by the error and its stack. Output is cut so that a report stays within `BROWSER_LIMITS.reportBytes`.
4. The server compares, diagnoses and sends `execution.result` exactly as for the sandbox. The browser never decides whether a case matched.

A report counts once, only from the participant who started that run, and only with one entry per input. Another count is `PAYLOAD_INVALID`, an unknown run is `NOT_FOUND`, and a report for a finished run is acknowledged and ignored. A report for an ended round is accepted. Without a report within `BROWSER_LIMITS.jobMs`, or with `unavailable`, the result is `provider_error`, which never counts as difficulty.

Consequences, accepted by the project owner: a learner who inspects the traffic can read the inputs of private cases, and could send a made-up report about their own program. There are no grades, and neither affects anyone else.

**Isolation in the browser.** Programs run only in workers built from `client/src/core/pythonRunner.js` and `javascriptRunner.js`, which the build puts in `/assets/runner/`. The server gives that folder its own policy: evaluation is allowed, and requests are refused (`connect-src 'none'`). One exception remains: `import()` can ask this app's own server for an address, but the program cannot read the reply, and no such address changes anything. The page itself keeps the strict policy, so a program copied from a classmate cannot act for the learner or send anything away. The page fetches the Python files and hands them to the worker.

**Feedback.** Levels open in order: hint, concept, repair. Skipping ahead is `PAYLOAD_INVALID`. Repeating an open level returns the same text. When hints are off the reply is `HINTS_DISABLED`. If the evidence fits no single known bug, `confident` is false and the text asks a question.

**Peers.** `peers.list` and `peers.open` need the caller's own submission in that same round. Otherwise the reply is `NOT_SUBMITTED`. `peers.available` goes only to participants who submitted in that round.

**Private always:** drafts, source outside `peers.open`, private tests (except inputs for a run in the learner's own browser), reference programs, bug signatures, unrevealed hints, attempt history, uploads, review requests by name. None of it appears in logs.

## Server module interface

`server/src/index.js` exports `createApp(options)` and starts listening only when run directly.

```js
createApp({ env, timings, limits, unitsDir, clientDir, logger, now, fetchImpl })
// => { listen({ port, host }): Promise<{ port }>, close(): Promise<void> }
```

Every option has a default. `timings` and `limits` are merged over the shared values, for tests. `clientDir` defaults to `client/dist` and is served with a strict content security policy when present. Unit files load from `docs/units/*.json` through `UnitSchema`, however many there are. Environment variables are listed in `.env.example`.

## Client store

`createRoomClient(options)` returns `{ connect, close, getState, subscribe, ...actions }`. Every action returns a promise that resolves with the ack result or rejects with `{ code, message, retryable }`. Options for tests: `browserRunner` (`{ prepare(language), execute({ language, source, inputs, signal }), close() }`, where `execute` resolves with a `BrowserOutcomeSchema` value), `url`, `WebSocketImpl`, `fetchImpl`, `storage`, `now`, `random`, `timings`.

```js
{
  connection: { status: 'idle'|'connecting'|'live'|'reconnecting'|'offline', attempt, lastSyncAt },
  restoring,          // true while a remembered room is being resumed
  clockOffset,        // server time minus local time, in ms
  room, self, session, roster, submission,  // from RoomSnapshot, or null
  submittedRounds,    // [{ roundId, title, level }], newest first
  // stale: edited since the run. preparing: true only while a browser language is still loading for this run.
  runs: { [roundId]: { status: 'idle'|'running'|'done', result, stale, preparing? } },
  feedback: { [attemptId]: Feedback[] },
  peers: { [roundId]: { items: SubmissionMeta[], opened: { [submissionId]: Submission } } },
  pendingLevel,       // latest requested level not yet confirmed, or null
  notice,             // { code, message } for room-level news, or null
  announcement,       // text for the live region, for example "New question: Loops, Challenge"
}
```

Actions: `create({ name, solo, unitId, level })`, `join({ name, code })`, `leave()`, `rotateCode()`, `claimEditor()`, `setDifficulty(level)`, `select({ unitId } | { setId })`, `next()`, `configure(settings)`, `publishSet(packId)`, `removeSet(setId)`, `submit({ language, source })`, `forceSubmit()`, `run({ language, source, stdin? })`, `reveal(attemptId, level)`, `requestReview(needed)`, `listPeers(roundId)`, `openPeer(roundId, submissionId)`. Also `setBrowserLanguages(languages)`, `prepareLanguage(language)`, which loads a browser language ahead of time and never rejects, `markEdited()` and `registerBufferProvider(fn)`, which returns an unregister function. `fn(roundId)` returns `{ language, source }` synchronously, or null.

`setDifficulty` keeps one request in flight. Later clicks replace the waiting level. After `STALE_REVISION` it retries only the latest level against the new revision.

`createMaterialsClient({ fetchImpl })` state is `{ status: 'idle'|'loading'|'ready'|'error', uploads: [{ id, name, status: 'waiting'|'sending'|'failed', error }], materials, packs, error }`. Actions are the names used in `App.jsx`. `retry(id)` takes a failed upload ID, which sends the file again, or the ID of a material that failed to be read, which reads it again. It polls only while a material is queued or being read. `setRoom(null)` clears everything.

## Shared class names

Defined in `client/src/styles/theme.css` inside `@layer base` or `@layer components`, so Tailwind utilities can adjust them. The token block stays outside any layer. The file is plain CSS without Tailwind directives.

| Class | Use |
| --- | --- |
| `csr-btn` with `csr-btn-primary`, `csr-btn-secondary` or `csr-btn-quiet` | Every button. Handles hover, press, focus, `:disabled` and `[aria-busy="true"]`. `[aria-pressed="true"]` shows the selected state. |
| `csr-field`, `csr-label` | Inputs, selects, text areas and their labels |
| `csr-section` | A block separated by a hairline |
| `csr-notice` | A message that needs attention |
| `csr-evidence` | Preformatted program output |
| `csr-dialog` | Native `<dialog>` surfaces |
| `csr-dot`, `csr-dot-active`, `csr-dot-stale` | Presence markers, always beside text |
| `csr-skip` | Skip link, visible on focus |
| `csr-field-code`, `csr-check`, `csr-summary`, `csr-compare`, `csr-dialog-wide` | Code inputs, check box rows, disclosure headings, side-by-side text, and wide dialogs |

Utilities available: approved colors, `p-1` to `p-16` on the token scale, `type-caption`, `type-body`, `type-label`, `type-section`, `type-title`, `type-code`, `rounded-field`, `rounded-panel`, `rounded-pill`, `shadow-lift`, `min-h-hit`, `w-rail`, `max-w-measure`, `md:` and `lg:`.

## Accessible names

Browser tests find elements by these names. Sentence case, exact text.

| Component | Names |
| --- | --- |
| RoomLobby | heading "What are you practicing?"; text box "Your name"; buttons "Practice solo", "Create a room", "Join room"; text box "Room code" |
| UnitPicker | combo boxes "Course", "Unit", "Starting level", "Language" |
| CodeWorkspace | region "Question" with the title as a heading; region "Code editor"; combo box "Language"; buttons "Run", "Submit"; button "Custom input" that opens text box "Input for your program" and button "Run with this input"; combo box "Earlier drafts"; button "Copy into editor"; status "Run status"; status "Submission status"; button "Edit in this tab"; toggle button "Review this concept again"; text box "Code" (the Monaco input) |
| FeedbackPanel | region "Feedback"; buttons "Show a hint", "Explain the concept", "Show a targeted repair" |
| ParticipantRoster | region "Participants"; text "3 active" with the dot directly to its left; list "Participant names" |
| OwnerControls | region "Host controls"; group "Difficulty" with one toggle button per level; buttons "Next question", "Submit for everyone", "Session options", "Custom study"; status "Class submission" |
| PeerDiffViewer | region "Compare approaches"; combo box "Question" when several rounds exist; list "Submitted classmates" with buttons "Compare with NAME", "Previous difference", "Next difference" |
| Confirmations | "Submit for everyone" asks "Collect now" or "Cancel"; "Delete set" asks "Confirm delete" or "Keep set"; "Copy into editor" may ask "Replace code" or "Keep my code" |
| Also | combo box "Published sets" with "Use this set"; toggle "Tab key moves focus"; button "Use the built-in questions"; group "Another room" with "Leave and join CODE" and "Stay here" |
| QrJoinModal | dialog "Join this room"; image "QR code for JOIN_URL"; text box "Join link"; buttons "Copy link", "New code", "Close" |
| SessionBuilder | dialog "Session options"; combo boxes "Mode", "Activity", "Question pool"; number fields "Questions", "Minutes"; check boxes "Random order", "Allow hints"; buttons "Apply", "Cancel" |
| StudyUpload | dialog "Custom study"; file input "Add files"; text box "Paste text or code"; buttons "Add text", "Clear private sources", "Close"; list "Sources" |
| MaterialReview | list "Extracted questions"; region "Review question"; text box "Question text"; buttons "Accept suggestion", "Reject suggestion", "Restore original", "Exclude", "Read again", "Prepare four levels"; combo boxes "Concept", "Source level", "Practice type"; check box "I reviewed all four questions"; button "Share with room" |
