# UniJob

Campus task marketplace for HCMUT (React 19 + TypeScript + Vite 8 + Tailwind v4 + Zustand + TanStack Query + Firebase Auth/Firestore/Storage/Hosting). Target: a real product for the university, not a demo.

## Layout
- `unijob-web/` — the web app (all npm commands run here). `src/services/*` own Firestore access; pages stay thin; types live in `src/types`.
- `unijob-web/firestore.rules` — Firestore uses the named database `kirigitejkf8095h`. Tests: `unijob-web/tests/unit/` (vitest unit), `unijob-web/tests/rules/` (rules, emulator, project `demo-unijob`), `tests/tooling/` (node:test for `scripts/` and `.claude/` hooks).
- `unijob-web/functions/` — Cloud Functions v2 (TS, Node 22, region `asia-southeast1`), its own package (`npm ci` there too). `src/admin.ts` binds the Admin SDK to `kirigitejkf8095h`; helpers in `src/lib/`. Tests: `functions/tests/unit` (no emulator) and `functions/tests/emulator`. Deploy notes: `unijob-web/functions/README.md`.
- `scripts/ci-local.mjs` — local CI, the only CI for now (see CI). `scripts/uj-merge.mjs` — merges a PR on local evidence. `ci/` — budgets, the coverage legacy list, and `last-run.json` (gitignored).
- `.claude/` — agent team (`agents/uj-*`), pipeline commands (`commands/uj-*`), the `uj-build` workflow, and guard hooks.
- `docs/specs`, `docs/plans`, `docs/runs` — pipeline artifacts.

## Prerequisites
- Node 24; Java ≥ 11 (Firestore rules tests on the emulator); `gh` logged in.
- gitleaks v8.21.2 for the secret scan: a binary on PATH (or `UJ_GITLEAKS=<path>`), else Docker. `--full` stays green without it (regex scan only), but `uj-merge.mjs` refuses to merge unless gitleaks ran clean over both the `<merge-base>..HEAD` history and the changed files. The scan uses the default rules only: `.gitleaks.toml`, `.gitleaksignore` and `gitleaks:allow` in the repo have no effect.
- Claude Code plugins: `superpowers`, `pr-review-toolkit`, `feature-dev`, `commit-commands` (all from `claude-plugins-official`).

## Commands
- Dev: `cd unijob-web && npm run dev`
- Unit tests: `npm test` · Rules tests: `npm run test:rules` (needs Java ≥ 11)
- Functions: `cd unijob-web/functions && npm test` (unit) · `cd unijob-web && npm run test:functions` (unit + emulator + coverage, needs Java ≥ 11)
- CI: `node scripts/ci-local.mjs --quick` (per task) · `--full` (before push)
- Merge: `node scripts/uj-merge.mjs <pr> [--dry-run]` from the worktree that holds the branch

## CI
- The GitHub workflow `CI` is disabled (`gh workflow disable CI`, December 2026: Actions quota used up), so no PR gets a check. The green local `--full` run on the exact tree is the merge evidence. Re-enable with `gh workflow enable CI`; `.github/workflows/ci.yml` is unchanged and runs the same script.
- Never write "CI passed" in a PR; write "local `--full` green" with the gate list.
- Gates run in parallel up to a limit taken from free memory (`scripts/ci/schedule.mjs`). `UJ_CI_JOBS=1` runs them one by one, `UJ_CI_JOBS=4` forces four. Emulator gates never overlap because they share ports.

## Pipeline (how every change is made)
`/uj-brainstorm <idea>` → spec ⛔ gate 1 → `/uj-plan <spec>` → plan ⛔ gate 2 → `/uj-build <plan>` (worktree, review/fix loop, full CI) → `/uj-ship <topic>` ⛔ gate 3 → PR. `/uj-status` shows where things stand.
`/uj-auto <goal>` runs the same stages without the three human gates, for when the owner delegates decisions and merging.
Inside `uj-build`: per-task reviewers see the plan; branch reviewers and the final gate are blind (diff only). `uj-adversarial-reviewer` tries to disprove blocking findings before they are fixed, and all reviewers re-read the diff after the last fix.
Spec, plan and code for a topic live on one branch `<type>/<topic>` cut from main.

## Rules
- NEVER add a `Co-Authored-By` trailer to commits, and NEVER add "Generated with Claude Code" or any AI footer to PRs. The guard-commit hook enforces the trailer rule.
- Every PR: `gh pr create --base main --assignee @me` (owner HieNguyen08).
- Conventional Commits. Branches `feat/…`, `fix/…`, `chore/…` from `main`.
- Commit only after `ci-local --quick` is green on the exact working tree; push only after `--full` is green on the exact HEAD tree (hook-enforced). The hooks do not stop a push to `main` (e.g. `git push origin HEAD:main`); that relies on GitHub branch protection.
- `git commit` / `git push` must be its own tool call: only `cd`, `git add`/`status`/`diff`/`log` and plain output commands may share it (hook-enforced; anything else could change files after the CI check).
- `firebase` stays on 12: version 13 adds `re2js` (about 240 kB before minification) to the entry bundle. 12 pins `@grpc/grpc-js` `~1.9`, which has a high advisory, hence the `^1.14.5` override in `unijob-web/package.json`; remove it with the upgrade to 13.
- TypeScript stays on 5.9: `typescript-eslint` does not support 7 yet. `@types/node` follows the Node version in use (24 for the web tooling, 22 for functions), not the latest.
- Only `uj-implementer` changes code inside the pipeline; reviewers and auditors are read-only.
- Money, escrow, reputation/XP, completion status and notifications to other users must be written server-side (Cloud Functions/Admin SDK). Never trust these fields from the client.
- Never weaken tests, rules or CI thresholds to get green. `it.fails('KNOWN HOLE …')` tests in `tests/rules` list open security holes. Fixing one means turning it into a normal `it`.
- Never write `.env*` or service-account files (hook-enforced). Emulator project id is always `demo-unijob`.
- UI copy is Vietnamese.
