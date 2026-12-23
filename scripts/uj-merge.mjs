#!/usr/bin/env node
// Merge a PR without GitHub CI: node scripts/uj-merge.mjs <pr number> [--dry-run]
// Run from the worktree that holds the PR branch. See scripts/ci/merge-gate.mjs for the conditions.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, headTree, repoRoot } from './ci/git.mjs';
import { mergeBlockers } from './ci/merge-gate.mjs';

const number = process.argv[2];
if (!/^\d+$/.test(number ?? '')) {
  console.error('usage: node scripts/uj-merge.mjs <pr number> [--dry-run]');
  process.exit(2);
}
const root = repoRoot(dirname(fileURLToPath(import.meta.url)));
const gh = (args) => execFileSync('gh', args, { cwd: root, encoding: 'utf8' }).trim();

git(root, ['fetch', 'origin', 'main']);
const pr = JSON.parse(gh(['pr', 'view', number, '--json', 'state,isDraft,baseRefName,headRefOid,mergeable,reviewDecision']));
const lastRunPath = join(root, 'ci', 'last-run.json');
const head = git(root, ['rev-parse', 'HEAD']);
const blockers = mergeBlockers({
  pr,
  head,
  headTree: headTree(root),
  lastRun: existsSync(lastRunPath) ? JSON.parse(readFileSync(lastRunPath, 'utf8')) : null,
  baseIsAncestor: git(root, ['merge-base', 'origin/main', 'HEAD']) === git(root, ['rev-parse', 'origin/main']),
  dirty: git(root, ['status', '--porcelain']) !== '',
});
if (blockers.length) {
  console.error(`PR #${number} not merged:\n${blockers.map((b) => `- ${b}`).join('\n')}`);
  process.exit(1);
}
if (process.argv.includes('--dry-run')) {
  console.log(`PR #${number} can be merged at ${head}`);
} else {
  // --match-head-commit: GitHub refuses if someone pushed after the check above
  gh(['pr', 'merge', number, '--merge', '--match-head-commit', head]);
  console.log(`PR #${number} merged at ${head}`);
}
