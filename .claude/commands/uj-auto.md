---
description: Autopilot — take a goal through spec, plan, build, PR and merge without asking (GitHub CI is off; local CI is the gate)
argument-hint: <goal, in any language>
---

Goal: $ARGUMENTS

The owner has delegated product, technical and merge decisions for this goal. Do not ask at gates 1–3; replace each one with the check below. Record every decision you make in the spec under "Decisions" with its reason, so it can be reversed later.

1. **Split.** Cut the goal into topics that can ship alone. Order: broken CI/dependencies → security → bugs → refactor → upgrades. One topic = one branch = one PR.
2. **Verify before planning.** For every suspected bug or hole, open the code and name the failing input. Check `git log -p` and `docs/backlog/` for intent. No failing input → it is a follow-up, not a task.
3. **Spec and plan** (replaces gates 1 and 2). Small topic (at most about 5 files, no data model change): the PR body is the spec. Otherwise follow `/uj-plan`, then have `uj-adversarial-reviewer` attack the plan; set `status: approved` with `approvedBy: autopilot` only when no `keep` verdict is left.
4. **Build** with `/uj-build`. `needs-human` in autopilot means: drop or re-plan that task, never lower a threshold.
5. **Ship** (replaces gate 3). Prepare as in `/uj-ship` (steps 1–2), push, open the PR, then `node scripts/uj-merge.mjs <pr>` from the worktree. The script refuses unless the full local run is green for the exact PR tree, gitleaks ran clean, and the branch contains the current `main`. Never merge around it.
6. **After each merge**, bring `main` into the next branch before its full run.

Still stop and ask when the step cannot be undone or leaves the repo: deploying, running a data migration, deleting production data, spending money, changing who can access the repo, or rewriting pushed history.

At the end report: PRs merged, what was verified by running it, what was not verified, decisions made, and manual steps left for the owner (deploy order, migrations).
