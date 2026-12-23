# Shared contracts

Frozen at BASE of the current work. The code in `shared/src/` is authoritative for data shapes, limits, timings and errors. `client/src/App.jsx` is authoritative for how components are composed. This file covers behavior and accessible names. Only the orchestrator changes any of them, and every change is announced to all three owners.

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
| `POST /materials` | `MaterialUploadSchema`: what the host's browser read from one file | 201 `MaterialSchema` |
| `DELETE /materials/:id`, `DELETE /materials` | | `{ "ok": true }`. Clearing also deletes draft packs and discards AI results in flight. |
| `GET /materials/:id/pages/:number` | | `image/jpeg` |
| `PATCH /items/:id` | `ItemPatchSchema` | `MaterialItemSchema` |
| `POST /items/:id/reparse` | `RereadSchema`: what the browser found when it read the question's pages again | `MaterialItemSchema` |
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
- `session.adjust { minutes?, hints? }` changes the timer or the hints at once and keeps the question count and the round. A changed `minutes` starts the timer again from now, and 0 turns it off. The same value changes nothing. `session.configure` still starts the set again. Hints stay off during an exam simulation, whatever the setting says.

**Presence.** The server sends `presence.ping` every 10 s and closes a connection silent for 25 s. A participant is `active` while any connection is live. With none, they are `reconnecting` for 60 s, then leave the roster but keep their identity until the room ends. `activeCount` counts `active` only and always equals the active entries in the list. An explicit leave removes them at once. If the owner leaves or drops, the room stays open and the owner keeps the role on return.

**Removing participants.** `room.removeParticipants { participantIds }`, for the host of a live room. IDs are the public roster IDs. They are random, new for every membership, and give no access. The actor, the room and the role come from the connection, never from the message.

1. The server drops repeated IDs. If the host is among them the whole request is `PAYLOAD_INVALID` and nobody is removed. In a solo session it is `NOT_FOUND`.
2. Each remaining target is `removed`, or `unavailable` when it is not a current member: left on their own, unknown, or from another room. Someone whose grace period ran out could still resume, so they count as `removed` and lose that way back. Someone shown as reconnecting is still a member and can be removed. A person who left and joined again under the same name has another ID and is not touched.
3. For each target the membership and its way back are cancelled first: session lookup, editor, grace timer, open runs and any class submission that still waits for them. A collection with nobody left to wait for completes at once.
4. The ack `{ removed, unavailable, roster }` goes to the host. A repeated `requestId` returns the first ack, whose older roster the client ignores by revision.
5. Every connection of a removed person gets `room.closed { reason: 'removed' }` and is then closed with `CLOSE_CODES.removed`. Everyone else gets the new roster and submission status.

Afterwards `room.resume` and a repeated old `room.join` or `room.create` request from that browser answer `REMOVED`, in every tab and after any delay. A new `room.join` with the code creates a new membership with a new ID. This is not a ban: to keep someone out, the host makes a new code first. Submissions already made stay comparable for the people who may compare them. The round, timer, drafts, languages and submissions of everyone else do not change.

**Client connection.** Backoff is `random(0.5..1) * min(10 s, 0.5 s * 2^attempt)`. The status is `live` in a room only after `room.resume` returns a snapshot. Until then the roster shows as stale. Older roster and session revisions are ignored. A `requestId` is reused when the client repeats a command after a dropped connection.

**Editor lease.** One connection per participant holds the editor. The first gets it, `editor.claim` moves it, and it passes on when the holder disconnects. Submitting, running and `collect.reply` need the lease, otherwise `EDITOR_ELSEWHERE`. A tab without it shows the draft read-only with a button to edit here.

**Drafts.** Drafts stay in the browser and are never sent for safekeeping. Storage is `localStorage`, keyed by room, participant, round, exercise and language. Leaving clears them, and so does room expiry. After a removal they stay in this browser. If the same page joins that room again, they move to the new membership and appear under earlier drafts. Source reaches the server only through `execution.run`, `submission.submit` and `collect.reply`.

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

**Reading study files.** The host's browser reads PDF, Word, PowerPoint, photos, text and code in one worker, `client/src/core/documentWorker.js`, from the same folder with the same policy, so a harmful file has no network and no session. The page hands it the library files it asks for. PDF.js reads PDF pages, Tesseract recognizes text in pictures, and `reader/document.py` in Pyodide splits the text into questions. Code in a file is read and never run. A file has 3 minutes. The file stays in the browser: the server gets page texts, small page pictures and questions, checks their size and shape, and decides what to flag. It never trusts them to be well meant. A `language` in the upload is the one to answer in, and counts only for code in a language outside `LANGUAGES`.

**Languages of a question.** `exercise.languages` lists the languages a question accepts. The workspace offers only those and switches to one of them if needed. The learner's own choice is kept for the next question.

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
  removal,            // { participantIds } while a removal waits for its answer, or null. Kept when the dialog closes.
  notice,             // { code, message } for room-level news, or null
  announcement,       // text for the live region, for example "New question: Loops, Challenge"
}
```

Actions: `create({ name, solo, unitId, level })`, `join({ name, code })`, `leave()`, `rotateCode()`, `claimEditor()`, `setDifficulty(level)`, `select({ unitId } | { setId })`, `next()`, `configure(settings)`, `adjust({ minutes?, hints? })`, `removeParticipants(participantIds)`, `publishSet(packId)`, `removeSet(setId)`, `submit({ language, source })`, `forceSubmit()`, `run({ language, source, stdin? })`, `reveal(attemptId, level)`, `requestReview(needed)`, `listPeers(roundId)`, `openPeer(roundId, submissionId)`. Also `setBrowserLanguages(languages)`, `prepareLanguage(language)`, which loads a browser language ahead of time and never rejects, `markEdited()` and `registerBufferProvider(fn)`, which returns an unregister function. `fn(roundId)` returns `{ language, source }` synchronously, or null.

`setDifficulty` keeps one request in flight. Later clicks replace the waiting level. After `STALE_REVISION` it retries only the latest level against the new revision.

`removeParticipants` allows one request at a time and applies the roster from the ack if it is newer. It resolves with `{ removed, unavailable, roster }`. If no answer arrives in time it rejects, and the host sees who is still there from the roster. On `room.closed { reason: 'removed' }` or a `REMOVED` refusal the client forgets the room without clearing its drafts, shows the `REMOVED` message as `notice`, and opens a fresh connection for the lobby. It never resumes that room by itself.

`createMaterialsClient({ fetchImpl, openReader })` state is `{ status: 'idle'|'loading'|'ready'|'error', uploads: [{ id, name, status: 'waiting'|'reading'|'sending'|'failed', error }], materials, packs, error }`. Actions are the names used in `App.jsx`. `addFiles(files, { language })` reads and sends one file at a time. `retry(id)` takes a failed upload ID. `reparseItem(id)` reads the question's pages again in the other of two ways: by the text of the file, or by recognizing its picture. It never polls. `setRoom(null)` clears everything.

## Shared class names

Defined in `client/src/styles/theme.css` inside `@layer base` or `@layer components`, so Tailwind utilities can adjust them. The token block stays outside any layer. The file is plain CSS without Tailwind directives.

Page layout classes are in `client/src/index.css`: `csr-page`, `csr-header`, `csr-main`, `csr-news`, `csr-room`, `csr-sidebar`, `csr-people`, `csr-question`, `csr-sidebar-foot`, `csr-icon`, `csr-mark`. Layout of the lobby and the workspace is in `client/src/core/core.css`, inside `@layer components`, with the prefix `csr-lobby` or `csr-work`.

| Class in theme.css | Use |
| --- | --- |
| `csr-btn` with `csr-btn-primary`, `csr-btn-secondary`, `csr-btn-quiet` (link-colored text), `csr-btn-plain` (ink text, no edge until hover) | Every button. Handles hover, press, focus, `:disabled` and `[aria-busy="true"]`. `[aria-pressed="true"]` shows the selected state. Icons inside are `Icon` from `client/src/Icon.jsx`. |
| `csr-btn-danger`, `csr-btn-danger-soft` | Red with white text for confirming a removal. A compact soft red pill for the launcher. |
| `csr-btn-icon`, `csr-btn-wide`, `csr-btn-row` | A square button with only an icon, a full-width button, and a button that is a row with its last icon at the end. `csr-btn-flush` aligns the text of a quiet button with the content above it. |
| `csr-segments` with `csr-segment` children | A segmented control. A segment is a `csr-btn` with `aria-pressed`, or a `<label>` around a visually hidden native radio input. `csr-segments-quiet` is the gray track with a white selected segment from the lobby. The default marks the selected segment in the primary color. Four segments become two by two when they do not fit. |
| `csr-rows`, `csr-row` | Hairline-separated setting rows. A row is `Icon?`, `csr-row-label`, then the value control. The whole row is the target. For a select that covers its row: `csr-row-value` with `aria-hidden`, then `<select class="csr-row-select">`. `csr-row-note` is small text under a row, `csr-row-stack` puts the label above the value, and `csr-rows-lobby` is the taller lobby version. |
| `csr-switch` | A native check box with `role="switch"`, drawn as a switch |
| `csr-tabs`, `csr-tab` | Tabs with an accent underline for `[aria-selected="true"]` |
| `csr-avatar`, `csr-tag` | A neutral initial, and a small neutral tag such as Host |
| `csr-field`, `csr-field-code`, `csr-label`, `csr-check` | Inputs, selects, text areas, their labels and check box rows. `csr-field-compact` is as wide as its content. |
| `csr-dialog`, `csr-dialog-wide`, `csr-dialog-head`, `csr-dialog-body`, `csr-dialog-foot` | Native `<dialog>` surfaces. With head, body and foot, only the body scrolls. |
| `csr-dialog-note`, `csr-dialog-settings`, `csr-dialog-remove`, `csr-names`, `csr-name`, `csr-picklist`, `csr-pick`, `csr-tick` | Used only inside the dialogs and the participant list of `client/src/features/` |
| `csr-section`, `csr-notice`, `csr-evidence`, `csr-compare`, `csr-summary` | Separated block, message that needs attention, preformatted output, side-by-side text, disclosure heading |
| `csr-dot`, `csr-dot-active`, `csr-dot-stale` | Presence markers, always beside text |
| `csr-skip` | Skip link, visible on focus |

Utilities available: approved colors, `p-1` to `p-16` on the token scale, `type-caption`, `type-body`, `type-label`, `type-section`, `type-title`, `type-display`, `type-lead`, `type-code`, `rounded-field`, `rounded-panel`, `rounded-pill`, `shadow-lift`, `shadow-float`, `min-h-hit`, `w-rail`, `w-sidebar`, `max-w-measure`, `md:` and `lg:`.

## Accessible names

Browser tests find elements by these names. Sentence case, exact text.

| Component | Names |
| --- | --- |
| Header | button "Join with code" (toggle, lobby only); button "Copy room code"; buttons "Invite", "Leave"; button "3 active, show participants" while the sidebar is out of sight; button "Difficulty & room settings" at the bottom of the sidebar |
| RoomLobby | heading "CodeStudy Room"; text "Let’s get started."; radio buttons "Practice solo", "Host a room" in the group "How to start"; text box "Your name"; button "Start practice" (solo) or "Create room" (host); button "Use my own study material" when uploads are on. Join view: heading "Join a room", text boxes "Your name", "Room code", buttons "Join room", "Back" |
| UnitPicker | combo boxes "Course", "Unit", "Language", "Difficulty" |
| QuestionPanel | region "Question" with the title as a level 1 heading; text "Question 1 of 10"; button "Next question" (host only); toggle button "Review later" |
| CodeWorkspace | region "Code editor"; tab list "Workspace views" with tabs named after the file, for example "main.py", and "Compare" or "Compare (2)"; combo box "Language"; toggle button "Wide editor"; button "Drafts and keys" that opens combo box "Earlier drafts" with button "Copy into editor" and toggle "Tab key moves focus"; button "Output" that opens region "Output and feedback"; button "Custom input" that opens text box "Input for your program" and button "Run with this input" in the same region; buttons "Run", "Submit"; status "Run status"; status "Submission status"; button "Edit in this tab"; text box "Code" (the Monaco input) |
| FeedbackPanel | region "Feedback"; buttons "Show a hint", "Explain the concept", "Show a targeted repair" |
| ParticipantRoster | region "Participants" with that heading; text "3 active" with the dot directly to its left; list "Participant names"; button "More (2)" or "Show less"; button "Remove" for the host |
| RemoveParticipants | dialog "Remove participants" described by "Select people to remove from this room."; list "People you can remove" with one check box per person, named by the display name; buttons "Done", "Remove (2)" and "Close"; status "Removal status"; text "No other participants in this room" |
| RoomSettings | dialog "Room settings"; buttons "Close", "Done"; text "Changes sync live" |
| OwnerControls | region "Host controls" inside Room settings; group "Difficulty" with one toggle button per level; buttons "Submit for everyone" and, when uploads are on, "Custom study"; status "Class submission" |
| PeerDiffViewer | region "Compare approaches"; combo box "Question" when several rounds exist; list "Submitted classmates" with buttons "Compare with NAME", "Previous difference", "Next difference" |
| Confirmations | "Submit for everyone" asks "Collect now" or "Cancel"; "Delete set" asks "Confirm delete" or "Keep set"; "Copy into editor" may ask "Replace code" or "Keep my code" |
| Also | combo box "Published sets" with "Use this set"; button "Use the built-in questions"; group "Another room" with "Leave and join CODE" and "Stay here" |
| QrJoinModal | dialog "Join this room"; image "QR code for JOIN_URL"; text box "Join link"; buttons "Copy link", "New code", "Close" |
| SessionBuilder | combo box "Timer" ("Off", minutes, "Custom…" that opens number field "Minutes" with button "Set timer"); switch "Allow hints"; disclosure "More session options" with combo boxes "Mode", "Activity", "Question pool", number field "Questions", check box "Random order" and button "Apply"; status "Session options status" |
| StudyUpload | dialog "Custom study"; file input "Add files"; text box "Paste text or code"; buttons "Add text", "Clear private sources", "Close"; list "Sources" |
| LanguageChoice | dialog "Choose a language" over StudyUpload; one radio button per language in the group "Language for answers"; buttons "Use Python", "Leave it out" or "Leave them out", "Close" |
| MaterialReview | list "Extracted questions"; region "Review question"; text box "Question text"; buttons "Accept suggestion", "Reject suggestion", "Restore original", "Exclude", "Read again", "Prepare four levels"; combo boxes "Concept", "Source level", "Practice type"; check box "I reviewed all four questions"; button "Share with room" |
