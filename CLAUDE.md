@AGENTS.md

# Claude Code instructions for CodeStudy Room

Treat the imported file as the shared source of truth. Load it explicitly if imports are unavailable. Carry these rules into each delegated task.

For the initial build, start with ECC's inline planning command and wait for explicit approval of the current plan. Do not use the built-in planner as a substitute. No implementation, repository changes or delegation during planning.

After approval, the main session owns the foundation, contracts, cross-app tests and coordination. Launch exactly three concurrent implementation subagents with separate branches and worktrees. Pass each the approved plan, BASE SHA, its absolute worktree path, writable paths, verification scope, interface contracts and reporting format. Workers must not spawn additional agents. Route follow-ups to the same owners.

Commit each coherent change. Never merge branches. Only the user integrates Git history. Run the scoped checks on each branch and the full script on disposable source exports. Distinguish verified behavior, fixture-only tests and blocked checks. Return branch names, commit summaries and outstanding risks. Do not push, publish or open PRs without authorization.
