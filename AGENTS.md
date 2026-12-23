# CodeStudy Room

A student can open a browser, practice a unit alone or with classmates, understand an unexpected result, and compare submitted approaches. No local IDE, compiler, account setup, points, ranking, or shaming. Treat every requirement below as an acceptance criterion.

## Planning and authority

- For the initial build, invoke ECC's /plan inline first. The plugin command is /ecc:plan. A manual /plan is acceptable only if it resolves to ECC. Use the full master prompt and this file. Planning is read-only. No file writes, code, installs, Git mutations, or subagents until the user explicitly approves the current plan. A change request means revise and wait again.
- After approval the orchestrator owns shared decisions. Follow repo conventions where compatible. Default for a new repo is React + Vite, JSX, Node.js, WebSockets, npm workspaces and plain CSS. Use supported, compatible versions and one root lockfile. Document assumptions and setup for contributors. Students need a browser only.
- Work independently through routine failures. Send shared needs to the orchestrator, continue unaffected work and return for fixes. Escalate only true blockers such as missing authorization, secrets or a destructive choice. Respect permission controls. Never invent a test result, a model selection or a successful provider response.

## Single writer per path

| Owner | Writable paths and responsibilities |
| --- | --- |
| Orchestrator | Shared files outside the three assignments, including root instructions, manifests and locks, build config, client entry and composition, shared contracts, docs/spec.md, docs/units/, scripts/verify.sh and cross-app tests. No edits inside specialist paths. |
| 1 · Frontend Core | Only client/src/core/ including CodeWorkspace.jsx, PeerDiffViewer.jsx, RoomLobby.jsx, OwnerControls.jsx, wsClient.js, scoped styles and colocated tests. Own the editor, client state, socket lifecycle and events. |
| 2 · Backend | Only server/src/ including index.js, roomGateway.js, codeRunner.js, feedbackEngine.js, submissionStore.js and colocated tests. Own authoritative state, execution, permissions and storage. |
| 3 · Secondary Features & Aesthetics | Only client/src/features/ and client/src/styles/ including QrJoinModal.jsx, UnitPicker.jsx, FeedbackPanel.jsx, ParticipantRoster.jsx, theme.css and colocated tests. Own shared visual rules and the first pass on screenshot fixes. |

Read across boundaries as needed. No cross-owner writes, including generated tracked files. Each worker reports its branch, worktree, BASE, tip SHA, commit summaries, changed files, checks with outcomes, known limitations and shared needs. Agent 3 takes props and callbacks from the shared contract, never a second WebSocket. The orchestrator specifies layout slots, exported components, interaction states and accessible names before parallel work. Route screenshot fixes that require markup or logic changes to the file owner.

## Git and integration

1. Preserve existing work. Inspect status and worktrees. Never stash, reset, clean, overwrite, force-push, rebase, cherry-pick, squash, pull, merge, approve a PR or enable auto-merge. **Only the user merges.** Local commits only unless separately authorized. Never stage secrets, other people's edits, dependencies or output.
2. After approval create a local foundation branch from the intended base. For an empty repo initialize only as necessary and make the first commit there. Include the two instructions, dependency and test setup, explicit module interfaces, room protocol, unit fixtures, composition entry, verification and spec checklist. Keep specialist paths reserved. Pin the resulting commit as BASE. Record starting ref and BASE separately.
3. Create three isolated Git worktrees, each on a fresh branch starting at the exact BASE SHA. Use unique names if occupied. Multiple branches are encouraged. Each worker verifies its absolute worktree root, branch and initial HEAD before edits. Use absolute paths and git -C for each operation. When using precreated worktrees, do not enable a second layer of automatic worktree creation. Never assume a shell retains its directory. Never operate on the main checkout from a worker.
4. Freeze contracts and dependency versions before dispatch. The orchestrator handles later shared edits on the foundation branch. Communicate revisions to all affected workers. Test with the updated shared files in a disposable copy if needed. Never import sibling commits into a branch.
5. Commit **after each logical unit**, including tests, with a descriptive message such as `feat(presence): deduplicate reconnected participants`. Stage explicit paths, inspect the staged diff and check ownership before every commit. Run focused tests first. Keep history reviewable and worktrees available for the user.
6. For combined verification, export the latest committed foundation to an empty temporary directory outside all worktrees. Export only each owner's tracked directories at its recorded tip, replacing those directories within that copy so deletions count. Check changes from BASE for out-of-scope files first. Use git archive or equivalent read-only exports. Never create a Git integration branch, merge commit, or copy the combined tree back. Record all four SHAs. Re-export and retest after fixes.

## Commands and test integrity

The orchestrator must implement these commands on the foundation before dispatch. If established tooling differs, provide equivalent wrappers and document the mapping. Run from the relevant worktree root, using Bash or Git Bash for shell scripts.

| Command | Expected result |
| --- | --- |
| `npm ci` | Install locked dependencies separately in each worktree and the temporary export. |
| `npm run dev` | Start the assembled browser client and server with documented configuration. |
| `npm run lint` | Static checks including token and forbidden style checks. |
| `npm test` | Noninteractive unit, component and contract tests. |
| `npm run build` | Production build of the complete app. |
| `npm run test:e2e` | Browser tests with separate owner, participant and outsider contexts. |
| `bash scripts/verify.sh` | Full lint, tests, production build and browser suite. Fail on any error. |
| `bash scripts/verify.sh --scope <scope>` | Explicit foundation, core, backend or features target. Lint, shared contracts, owned tests and real build or server startup check for that target. |

- Branch targets must build actual owned modules using isolated test entry points and documented fixtures for absent siblings. Give each target a fixed expected file/test list. Missing required modules, zero tests, unexpected skips or failed commands fail the run. Never silently downgrade full verification to scoped verification. Report scope and any fixture use.
- Write regression tests for defects. **Never skip, delete, comment out, weaken or narrow tests to pass.** No focused-only suites, suppressed failures, lowered thresholds, disabled checks, blind snapshot updates, fake production success or bypassed hooks. Preserve existing checks. Fix the cause and rerun. Separate live-provider evidence from deterministic adapter tests. Missing live credentials must be explicit in the report.
- Update docs/spec.md with requirement, owner, acceptance test and actual evidence. Verify each final branch tip and the disposable assembly. On failure send the smallest reproducible case to its owner, fix, commit, and rerun. A branch pass alone cannot establish end-to-end readiness.

The assembled browser suite must exercise solo practice in two languages, code and QR joining, presence reconciliation after a dropped connection, individual submit, a rejected non-owner request, simultaneous owner submit with a duplicate delivery and a missing client, progressive feedback, peer diff access and denial for outsiders. Decode the QR and verify its destination. Include an assertion that pre-submit messages contain no peer source.

## Product contracts

- **Units and execution.** Seed at least two beginner units with meaningful problems and test cases, including edge cases. In docs/units/ store versioned problem IDs, concept, invariant, public examples, private tests, common-bug signatures and graduated hints. Test that each fixture maps to a real invariant. Serve only a public projection. Let users choose from the runner's tested language allowlist, initially at least two languages. Bundle Monaco and its workers for the browser. Retain separate drafts per room, problem, participant and language.
- **Rooms.** Support solo, create, join by short expiring code and QR for the same public join URL with manual fallback. Never embed owner credentials in links. Show a green dot immediately left of a labeled active count plus a visible list of active names, including the owner. Above three active people, show the first three and a More (N) disclosure for the rest. People who are reconnecting stay visible and are never part of N. Derive both from one versioned server roster keyed by participant ID. Handle duplicate names, tabs, join, leave, timeout, reconnect and stale events. Mark stale presence visibly.
- **Removal.** Only the authenticated host of a live room removes participants, by their public roster ID. The server cancels the membership and its way back before it closes that person's connections, tells them privately, and sends everyone else a new roster. It never touches the round, timer, drafts, languages or earlier submissions of anyone. It is not a ban: joining again with the code creates a new membership. The dialog stays open across removals and never opens or closes with the participant list.
- **Protocol.** Freeze event names, payload schemas, role checks, acknowledgments, error codes, heartbeat interval, timeout, backoff with jitter, rejoin, revision ordering, room expiry and retention. Use server-issued identity, room-scoped authorization on every operation, origin checks, secure transport in production, payload validation and rate limits. Keep tokens, source and private tests out of logs. Treat code and output as untrusted text.
- **Submit.** Bind requests to room, round, participant and unique submission ID. Allow individual submission. Owner-only force-submit starts one server round for all eligible participants. Request each connected editor's current buffer immediately, including unsaved changes. Acknowledge, deduplicate retries and freeze one snapshot per participant per round. Preserve prior individual submissions. On deadline explicitly mark missing responses or clearly identify a last acknowledged draft with its revision and age. Never claim an offline buffer is current. Document retry and late-join policy. Show pending, submitted and unavailable states without scores.
- **Execution boundary.** Use a server-side adapter for a hosted sandbox such as Judge0 or a compatible API. Never run student code on the app host. Keep credentials server-side. Enforce CPU, memory, wall-time, output, network and request limits through the provider and gateway. Normalize compiler, runtime, timeout, test and provider errors. Never confuse infrastructure failures with learning difficulties.
- **Feedback.** Track attempt and difficulty evidence privately per participant, unit and problem. First diagnose a likely misconception from actual compiler output or expected versus observed results. Then retrieve the matching curated invariant. Then explain why, revealing one level at a time from hint to concept to targeted repair. Distinguish the three pipeline stages from the three learner-facing levels. Show safe evidence, avoid guessing when ambiguous, and never expose hidden tests, a complete solution or a punitive verdict. Never say “wrong” in coaching copy. Example hint for an empty loop result could be “What is the counter before the first iteration?” Test ambiguous evidence, success and provider outages.
- **Peer review.** Enforce access server-side. A submitted participant may compare their own and other submitted snapshots for the same room, problem and round. Drafts, unsubmitted viewers, unrelated rooms and expired sessions are excluded. Reveal newly submitted peers as they arrive. Use read-only Monaco Diff with author and language labels, an empty state, inline narrow-screen mode and keyboard access. Never broadcast private source as part of presence.

## Closed design system

Agent 3 must put the following block in client/src/styles/theme.css verbatim before styling. This is the entire authored token set. Agents 1 and 3 must consume it. Any extension requires an explicit shared design decision recorded by the orchestrator in this file and mirrored by Agent 3 in theme.css. Use Anthropic's frontend-design skill if available within the approved scope. These constraints win over stylistic defaults.

```css
:root {
  --surface: #FFFFFF;
  --surface-muted: #F5F8FA;
  --surface-selected: #EAF4FF;
  --ink: #102033;
  --ink-muted: #526478;
  --line: #DCE5EB;
  --control-line: #697D90;
  --accent: #007AFF;
  --primary: #0071E3;
  --primary-hover: #0066CC;
  --primary-pressed: #005BB8;
  --on-primary: #FFFFFF;
  --link: #0066CC;
  --focus: var(--primary);
  --presence: #007A4B;
  --success: var(--presence);
  --issue: #A13C27;
  --danger: #AF3337;
  --danger-hover: #90292C;
  --diff-add: #E4F6EE;
  --diff-remove: #FCEDE8;
  --scrim: rgb(16 32 51 / 40%);
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --mono: "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  --caption: 500 0.8125rem/1.4 var(--sans);
  --body: 400 1rem/1.5 var(--sans);
  --label: 600 0.9375rem/1.4 var(--sans);
  --section: 600 1.25rem/1.3 var(--sans);
  --title: 700 2rem/1.15 var(--sans);
  --display: 700 clamp(3rem, 8vw, 7rem)/1 var(--sans);
  --lead: 400 clamp(1.25rem, 2.75vw, 2.5rem)/1.3 var(--sans);
  --tight: -0.03em;
  --code: 400 0.9375rem/1.6 var(--mono);
  --s0: 0;
  --s1: 4px;
  --s2: 8px;
  --s3: 12px;
  --s4: 16px;
  --s5: 20px;
  --s6: 24px;
  --s8: 32px;
  --s10: 40px;
  --s12: 48px;
  --s16: 64px;
  --radius-field: 12px;
  --radius-panel: 22px;
  --radius-pill: 999px;
  --hairline: 1px;
  --ring: 2px;
  --hit: 44px;
  --rail: 18rem;
  --sidebar: 23rem;
  --measure: 68ch;
  --lift: 0 3px 10px rgb(16 32 51 / 12%);
  --float: 0 20px 70px rgb(16 32 51 / 20%);
  --quick: 120ms;
  --settle: 180ms;
  --ease: cubic-bezier(.2, .7, .2, 1);
  --press: scale(.98);
}
```

- No extra authored colors, fonts, spacing, radii, shadows or timing literals in components, inline styles, SVGs or utility classes. Allow currentColor, transparent, inheritance, zero, intrinsic sizing, fluid layout math, measured geometry and structural breakpoints at 48rem and 72rem. Allow native forced colors and third-party geometry. Map Monaco theme, syntax, diff and font options from the resolved tokens through one adapter. No hard-coded second palette. If Tailwind v4 is already used, reset defaults with `@theme { --*: initial; }` and map only approved tokens via `@theme inline`. Ban arbitrary-value utilities. Enforce through lint plus a token parity test.
- White canvas, restrained cool secondary surfaces, generous spacing, hairline separators, monochrome line icons from `client/src/Icon.jsx`. No illustration, purple gradients, glass effects, Inter defaults, dashboard card grids, decorative blobs, floating badges or ornamental shadows. Only dialogs float. Prioritize actual work and readable instructions.
- Primary buttons use `--primary` with white text, the field radius and a minimum 44px target. Shift to the hover color and lift on hover, pressed color and scale on active. `--accent` is for active marks only, never for text. `--danger` with white text is only for confirming a removal. The compact Remove launcher is a soft red pill. Secondary buttons are white with a visible edge. Keep visible keyboard focus with offset, labeled icons, disabled and busy states, reduced-motion support and non-color cues. Require WCAG AA text contrast and 3:1 meaningful controls. Hairlines are decorative only.
- The lobby is a split layout: the project title and “Let’s get started.” on the left, a compact picker on the right, and Join with code in the header. The workspace has two columns and no right rail. The sidebar holds participants above the question, with Difficulty & room settings pinned at its bottom. The editor fills the rest, with output, Run and Submit anchored below it. Output and feedback open in a drawer above that bar, so nothing empty stays on screen. Preserve the editor and focus when panes resize. On narrow screens the question stacks above the editor, participants open from the count in the header, and the page never scrolls sideways. Dialogs trap then restore focus and support Escape. The QR dialog offers a copyable link.
- Prove the design on lobby, editor, long-name roster, all feedback levels, peer diff, modal, loading, empty, offline, error and success states. Check 390, 768 and 1440px widths, 200% zoom, keyboard navigation and reduced motion. Check clipping, overflow, hover, press, contrast, focus and stale status. Use browser checks when available. The user supplies screenshots for follow-up fixes. Never require screenshots to start.
