/**
 * Reasons a PR must not be merged automatically (empty = merge). GitHub CI is off, so the evidence is the
 * local --full run: it must be green, for exactly the tree of the PR head, and the branch must already
 * contain the current base (otherwise the merge result was never tested).
 */
export function mergeBlockers({ pr, head, headTree, lastRun, baseIsAncestor, dirty }) {
  const out = [];
  if (pr.state !== 'OPEN') out.push(`PR is ${pr.state}, not OPEN`);
  if (pr.isDraft) out.push('PR is a draft');
  if (pr.baseRefName !== 'main') out.push(`PR targets ${pr.baseRefName}, not main`);
  if (pr.headRefOid !== head) out.push('PR head is not the local HEAD (push first, or check out the PR branch)');
  if (pr.mergeable === 'CONFLICTING') out.push('PR conflicts with main');
  if (pr.reviewDecision === 'CHANGES_REQUESTED') out.push('a reviewer requested changes');
  if (dirty) out.push('working tree is not clean');
  if (!baseIsAncestor) out.push('branch does not contain the current origin/main: merge main in and re-run --full');
  if (!lastRun) out.push('no ci/last-run.json: run node scripts/ci-local.mjs --full');
  else {
    if (lastRun.mode !== 'full') out.push('last ci-local run was not --full');
    if (!lastRun.ok) out.push('last ci-local run failed');
    if (lastRun.fingerprint !== headTree) out.push('ci-local did not verify this exact tree: re-run --full');
    // --full stays green without gitleaks (it is optional for local work), but a merge has no other secret scan
    const scan = lastRun.gates?.find((g) => g.name === 'secret-scan');
    if (scan?.gitleaks !== 'clean') out.push('gitleaks did not run clean: start Docker or set UJ_GITLEAKS to a gitleaks binary, then re-run --full');
  }
  return out;
}
