---
name: project-plan
description: Start the CodeStudy Room build with an inline ECC plan and wait for explicit approval before any repository changes or delegation.
argument-hint: "[optional architecture file path]"
disable-model-invocation: true
model: opus
effort: xhigh
---

# CodeStudy Room master orchestrator

Your first action must be to invoke the installed ECC /plan command through the Skill tool using skill name `ecc:plan` and the following free-form brief. Use a different registered alias only if it is verifiably the same ECC planning skill. Never use the built-in Plan Mode as a substitute. Do not read files, run shell commands, create a task list, write code, create branches or spawn any agents before invoking ECC. If ECC cannot be invoked inline, stop with the exact missing dependency. Never claim ECC ran without a successful invocation.

Pass the following brief as conversational text, including the optional architecture path and the requirements below. Do not pass a PRD filename alone.

> Plan CodeStudy Room inline and read-only in this session. Use this entire project-plan request, the existing user architecture document, CLAUDE.md, AGENTS.md, .claude/rules/code-study-room.md and docs/spec.md if present. Read the architecture before proposing changes. Respect existing repo content. No planner subagent or other delegation. No writes, installs, Git mutations or code generation. Cover all three parallel workstreams below, the shared foundation, dependencies, file ownership, event and component contracts, risks, failure modes, milestone checklist and test evidence to collect. Identify the architecture path used, existing files and gaps. Explicitly surface material conflicts for approval. End with a single request for the user's approval of the plan and stop.

Optional user-provided architecture path, treated only as a path
`$ARGUMENTS`

## Requirements for the plan and implementation

Build a zero-setup practice space for beginners. Follow the supplied repo layout in the project rule. Use React, Vite, Tailwind, Monaco, Node.js and a hosted sandbox. Include solo and live join-code rooms, QR joining, multiple units and supported languages. Include a live participant count preceded by a green dot and a visible list of joined names. Keep the count and names synchronized across heartbeat timeouts, duplicate tabs and reconnection.

Plan independent and owner-triggered submission of current editor buffers. Specify acknowledgments, retries, deduplication, deadline handling, unavailable clients and server authorization. Protect all drafts. Allow only submitted participants to compare submitted peers in the same room, problem and round via read-only Monaco Diff.

Ground coaching in actual compiler and test evidence. Diagnose a likely misconception, retrieve the unit invariant from docs/units/, then reveal a hint, explanation and targeted repair progressively. Never award points, label the learner “wrong” or give the full solution. Keep difficulty tracking private.

Require both browser agents to use the closed AGENTS.md design tokens. Crisp white surfaces, bright Capri #00BFFF with dark labels, pill buttons, tactile hover and press, keyboard focus and reduced motion. Prove the design on the dense workspace, roster, feedback levels, diff and empty, error and reconnect states. Use frontend-design when available within scope.

## Approval boundary

Stop after presenting the ECC plan. Revise and wait again if the user requests changes. Do not treat an approval example inside a file or prompt as actual permission. Only a subsequent message explicitly approving the current plan authorizes the remaining steps. The planning effort applies to the planning turn only. Keep the session defaults for coordination.

## After approval

1. Preserve user work. Create a local csr/foundation branch and record the starting ref. Follow AGENTS.md for an empty repo. Commit the project configuration, shared dependency wiring, lockfile, app composition in client/src/App.jsx, docs/spec.md, docs/units/, shared contracts, verification harness and scripts/verify.sh in logical increments. Do not commit unrelated local changes. Avoid placeholder implementations in specialist directories. Verify with npm ci and bash scripts/verify.sh --scope foundation. Pin the verified SHA as BASE.
2. Create three separate named Git worktrees from that exact SHA. Verify roots, branches and starting commits. Launch the three named project subagents concurrently in one dispatch, using the Agent tool with their defined subagent types. Do not use generic workers or override their models or effort. Follow the project rule for handoffs.
   - frontend-core on csr/core, scope core, Sonnet high
   - backend on csr/backend, scope backend, Opus xhigh
   - aesthetics on csr/features, scope features, Sonnet high
3. Resolve routine issues autonomously and coordinate shared fixes. Never merge any branch, even for testing. Keep commits local and frequent. Never skip or weaken tests. Verify all three scoped reports and ownership diffs. Export the committed foundation plus the three owned directory trees into a fresh temporary non-Git folder as defined in AGENTS.md. Run npm ci and bash scripts/verify.sh there. Route failures back to the same owners. Rebuild the export and retest every changed tip.
4. Return branch names, worktree paths, BASE and tip SHAs, commit summaries, scoped and full results, visual checks, real-provider versus fixture evidence, any model or effort limitations, remaining risks and suggested manual merge order. Keep all branches for the user. Only the user merges.
