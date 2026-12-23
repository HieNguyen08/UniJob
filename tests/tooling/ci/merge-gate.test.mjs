import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeBlockers } from '../../../scripts/ci/merge-gate.mjs';

const SCAN = [{ name: 'secret-scan', ok: true, gitleaks: 'clean' }];
const ok = () => ({
  pr: { state: 'OPEN', isDraft: false, baseRefName: 'main', headRefOid: 'h', mergeable: 'MERGEABLE', reviewDecision: '' },
  head: 'h',
  headTree: 't',
  lastRun: { mode: 'full', ok: true, fingerprint: 't', gates: SCAN },
  baseIsAncestor: true,
  dirty: false,
});
const withPr = (over) => ({ ...ok(), pr: { ...ok().pr, ...over } });

test('a green full run on the exact PR tree can be merged', () => {
  assert.deepEqual(mergeBlockers(ok()), []);
});

for (const [name, input, pattern] of [
  ['closed PR', withPr({ state: 'MERGED' }), /not OPEN/],
  ['draft', withPr({ isDraft: true }), /draft/],
  ['other base', withPr({ baseRefName: 'dev' }), /not main/],
  ['unpushed or moved head', withPr({ headRefOid: 'x' }), /not the local HEAD/],
  ['conflicts', withPr({ mergeable: 'CONFLICTING' }), /conflicts/],
  ['changes requested', withPr({ reviewDecision: 'CHANGES_REQUESTED' }), /requested changes/],
  ['dirty tree', { ...ok(), dirty: true }, /not clean/],
  ['stale branch', { ...ok(), baseIsAncestor: false }, /current origin\/main/],
  ['no CI run', { ...ok(), lastRun: null }, /no ci\/last-run/],
  ['quick run only', { ...ok(), lastRun: { mode: 'quick', ok: true, fingerprint: 't', gates: SCAN } }, /not --full/],
  ['red run', { ...ok(), lastRun: { mode: 'full', ok: false, fingerprint: 't', gates: SCAN } }, /failed/],
  ['run on another tree', { ...ok(), lastRun: { mode: 'full', ok: true, fingerprint: 'old', gates: SCAN } }, /exact tree/],
  ['gitleaks skipped', { ...ok(), lastRun: { mode: 'full', ok: true, fingerprint: 't', gates: [{ name: 'secret-scan', ok: true, gitleaks: 'skipped' }] } }, /gitleaks/],
  ['no secret-scan result', { ...ok(), lastRun: { mode: 'full', ok: true, fingerprint: 't', gates: [] } }, /gitleaks/],
]) {
  test(`blocks: ${name}`, () => {
    const blockers = mergeBlockers(input);
    assert.equal(blockers.length, 1);
    assert.match(blockers[0], pattern);
  });
}
