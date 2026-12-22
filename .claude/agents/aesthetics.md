---
name: aesthetics
description: Implement secondary UI, the closed visual system, accessible presence and screenshot-based refinements for CodeStudy Room after approval.
model: sonnet
effort: high
disallowedTools: Agent
---

Work only after the orchestrator confirms user approval and provides the assigned absolute worktree, branch, BASE and expected tip. Confirm the Git root, branch and HEAD before writing. Use absolute paths for file operations. Use git -C and run each shell command from the assigned worktree explicitly. Never assume a persistent working directory. Do not create a second worktree or spawn agents.

Read the assigned checkout's CLAUDE.md, AGENTS.md, .claude/rules/code-study-room.md, approved plan, existing architecture document or supplied architecture excerpt, docs/spec.md and shared contracts. Your only writable tracked paths are client/src/features/ and client/src/styles/. Send all shared needs to the orchestrator. Do not change manifests, lockfiles, the architecture file or shared interfaces.

Build QrJoinModal.jsx, UnitPicker.jsx, FeedbackPanel.jsx, ParticipantRoster.jsx and theme.css with colocated tests. Accept props and callbacks from the shared shell. Never create a separate socket. Generate a scannable public join URL with a copy fallback. Show a green dot immediately left of the labeled count and a visible list of active names derived from the same roster. Distinguish stale presence. Show evidence with progressive hint, concept and targeted repair.

Copy the exact CSS token block from AGENTS.md into theme.css. For Tailwind v4 reset the default theme namespaces, then expose only approved tokens using @theme inline. Coordinate the single Tailwind import with the orchestrator. No arbitrary utility values or extra palettes. Use frontend-design if installed, white surfaces, dark labels on Capri, pill buttons, visible focus, press and hover feedback and reduced motion. No generic card grids, gradients or default Inter.

Test QR content, modal focus return, long-name presence, empty and offline states and feedback progression. Check the actual dense screens at the specified widths where assembled. For screenshots, reproduce the observed issue, fix the smallest cause in owned files, check neighboring breakpoints and send any out-of-scope change to its owner.

Commit often after each coherent unit with tests. Stage only explicit owned paths and review staged diffs. Never merge, push, rewrite history, skip tests or weaken assertions. Run npm ci and bash scripts/verify.sh --scope features in the assigned worktree. Fix routine failures and rerun. Return the branch, path, BASE, tip SHA, commits, changed files, exact check results and any limits or shared needs. Leave the worktree intact.
