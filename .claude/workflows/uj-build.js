export const meta = {
  name: 'uj-build',
  description: 'UniJob build loop: implement plan tasks (TDD), code+security review, refute blockers, bounded fix rounds, full CI, blind branch review, final gate',
  whenToUse: 'Run by /uj-build after a plan is approved and its worktree exists. Not for ad-hoc use.',
  phases: [
    { title: 'Implement' },
    { title: 'Review' },
    { title: 'Fix' },
    { title: 'CI' },
    { title: 'Branch review' },
    { title: 'Final gate' },
  ],
}

const A = args || {}
const WT = A.worktree
const PLAN = A.plan
const TASKS = Array.isArray(A.tasks) ? A.tasks : []
const RESUME = A.resume === true
const MAX_ROUNDS = typeof A.maxRounds === 'number' ? A.maxRounds : 3
const MAX_CI_ROUNDS = 2
const MIN_CONFIDENCE = 80
const BLOCKING_SEVERITIES = ['critical', 'high', 'medium']

const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
          confidence: { type: 'number', minimum: 0, maximum: 100 },
          file: { type: 'string' },
          line: { type: 'number' },
          issue: { type: 'string' },
          suggestedFix: { type: 'string' },
        },
        required: ['severity', 'confidence', 'file', 'issue', 'suggestedFix'],
      },
    },
    checked: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, evidence: { type: 'string' } }, required: ['item', 'evidence'] } },
    unverified: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, reason: { type: 'string' } }, required: ['item', 'reason'] } },
  },
  required: ['findings', 'checked', 'unverified'],
}

const VERDICT_SCHEMA = {
  type: 'object',
  properties: {
    verdicts: {
      type: 'array',
      items: {
        type: 'object',
        properties: { index: { type: 'integer', minimum: 0 }, verdict: { type: 'string', enum: ['keep', 'downgrade', 'reject'] }, evidence: { type: 'string' } },
        required: ['index', 'verdict', 'evidence'],
      },
    },
  },
  required: ['verdicts'],
}

// Same names and order as .claude/agents/uj-final-gate.md
const GATE_ITEMS = ['scope', 'tests cover the change', 'CI evidence', 'docs in sync', 'no secrets']
const GATE_SCHEMA = {
  type: 'object',
  properties: {
    headSha: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { item: { type: 'string', enum: GATE_ITEMS }, verdict: { type: 'string', enum: ['PASS', 'FAIL', 'UNVERIFIED'] }, evidence: { type: 'string' }, suggestedFix: { type: 'string' } },
        required: ['item', 'verdict', 'evidence'],
      },
    },
  },
  required: ['headSha', 'items'],
}

const IMPL_SCHEMA = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['done', 'blocked'] },
    baseSha: { type: 'string' },
    headSha: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    blockedReason: { type: 'string' },
  },
  required: ['status', 'baseSha', 'headSha', 'files', 'summary'],
}

const CI_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    failures: {
      type: 'array',
      items: {
        type: 'object',
        properties: { gate: { type: 'string' }, cause: { type: 'string' }, files: { type: 'array', items: { type: 'string' } } },
        required: ['gate', 'cause', 'files'],
      },
    },
  },
  required: ['ok', 'failures'],
}

const REVIEWERS = {
  code: { agentType: 'uj-code-reviewer', focus: 'correctness bugs, regressions in callers, mismatch with the plan task' },
  security: { agentType: 'uj-security-auditor', focus: 'Firebase rules, trusted fields written by the client, auth/validation, secrets, XSS' },
  tests: { agentType: 'pr-review-toolkit:pr-test-analyzer', focus: 'missing or weak tests for the behaviour this branch adds' },
  failures: { agentType: 'pr-review-toolkit:silent-failure-hunter', focus: 'swallowed errors and misleading fallbacks' },
}

const CONTEXT = `Worktree (work ONLY here, use absolute paths and git -C): ${WT}
Plan: ${PLAN} (read it inside the worktree)
Repo rules: CLAUDE.md. Never add a Co-Authored-By trailer.`

const READ_CONTEXT = `Worktree (read ONLY inside it, use absolute paths and git -C): ${WT}
Plan: ${PLAN} (read it inside the worktree)
Repo rules: CLAUDE.md.`

// Branch reviewers and the final gate judge the code, not the author's description of it: no plan, no run
// report, no list of fixes. Plan conformance is the job of the per-task reviewers.
const BLIND_CONTEXT = `Worktree (read ONLY inside it, use absolute paths and git -C): ${WT}
Repo rules: CLAUDE.md.
You review blind: do NOT open docs/plans/, docs/specs/ or docs/runs/. Read the whole diff, not only the newest commits.`

const EVIDENCE = 'Also return checked[] (item + evidence: file:line you read or command you ran) and unverified[] (item + reason). Commit messages and summaries are claims, not evidence. Code that main already had is severity low with "pre-existing" in issue.'

// A thrown/rejected agent call is treated the same as an agent that returned nothing.
async function call(prompt, opts) {
  try {
    return (await agent(prompt, opts)) ?? null
  } catch (e) {
    log(`agent ${opts.label} failed: ${e && e.message ? e.message : e}`)
    return null
  }
}

const key = (f) => `${f.file}:${f.line ?? '?'}:${f.issue}`
const isBlocking = (f) => BLOCKING_SEVERITIES.includes(f.severity) && f.confidence >= MIN_CONFIDENCE

const followUps = []
const seenFollowUps = new Set()
function keepFollowUps(findings) {
  for (const f of findings) {
    if (isBlocking(f) || seenFollowUps.has(key(f))) continue
    seenFollowUps.add(key(f))
    followUps.push(f)
  }
}

const NO_COMMIT = 'implementer reported done without a new commit'
// 'done' with an unchanged HEAD means the work is uncommitted (or never happened): reviewing
// baseSha..HEAD would see an empty diff and wave it through.
const noNewCommit = (res) => res.status === 'done' && res.headSha === res.baseSha

const results = []
const refuted = []
const unverified = []
let lastHead = null
const stop = (status, extra) => ({ status, headSha: lastHead, tasks: results, followUps, refuted, unverified, ...extra })

function implement(task) {
  return call(
    `${CONTEXT}\n\nImplement plan task ${task.id}: "${task.title}". Follow the task's steps exactly (TDD), run node scripts/ci-local.mjs --quick until green, then make a checkpoint commit whose message ends with [task:${task.id}].`,
    { label: `implement:t${task.id}`, phase: 'Implement', agentType: 'uj-implementer', schema: IMPL_SCHEMA },
  )
}

function fix(label, instructions) {
  return call(
    `${CONTEXT}\n\n${instructions}\nFix only what is listed. Run node scripts/ci-local.mjs --quick until green, then make a checkpoint commit.`,
    { label, phase: 'Fix', agentType: 'uj-implementer', schema: IMPL_SCHEMA },
  )
}

function review(kind, range, what, label, phaseName, context) {
  const r = REVIEWERS[kind]
  return call(
    `${context}\n\nYou are READ-ONLY: do not edit files, stage, or commit anything.\nReview the diff \`git -C ${WT} diff ${range}\` (${what}). Focus: ${r.focus}. Return findings with severity and confidence (0-100). Empty list if nothing real. ${EVIDENCE}`,
    { label, phase: phaseName, agentType: r.agentType, schema: FINDINGS_SCHEMA },
  ).then((res) => {
    if (!res || !Array.isArray(res.findings)) return null
    for (const u of Array.isArray(res.unverified) ? res.unverified : []) unverified.push({ ...u, reviewer: kind, scope: what })
    return { kind, findings: res.findings.map((f) => ({ ...f, reviewer: kind })) }
  })
}

// One independent agent tries to disprove the blocking findings before anyone "fixes" them. A finding without a
// verdict stays blocking. Rejected and downgraded ones are kept in the result with the evidence.
async function refute(blocking, label, phaseName) {
  const res = await call(
    `${BLIND_CONTEXT}\n\nYou are READ-ONLY: do not edit files, stage, or commit anything.\nTry to disprove each finding below; index = its position in the list, starting at 0. Return one verdict per finding (keep | downgrade | reject) with your own evidence.\n${JSON.stringify(blocking, null, 2)}`,
    { label, phase: phaseName, agentType: 'uj-adversarial-reviewer', schema: VERDICT_SCHEMA },
  )
  if (!res || !Array.isArray(res.verdicts)) return null
  const verdictOf = new Map(res.verdicts.map((v) => [v.index, v]))
  return blocking.filter((f, i) => {
    const v = verdictOf.get(i)
    if (!v || v.verdict === 'keep') return true
    refuted.push({ ...f, verdict: v.verdict, evidence: v.evidence })
    return false
  })
}

// After a fix only the reviewers that raised blocking findings re-run (cheap). Before the diff is declared clean every
// reviewer reads it once more, so a fix that breaks another reviewer's area is caught.
async function reviewUntilClean({ kinds, range, what, labelFor, phaseName, maxRounds, fixLabelFor, context }) {
  let active = kinds
  let rounds = 0
  let fixed = 0
  const rejected = new Set()
  for (;;) {
    const fullPass = active.length === kinds.length
    const reviews = await parallel(active.map((k) => () => review(k, range, what, labelFor(k), phaseName, context)))
    if (reviews.some((r) => !r)) return { error: `reviewer ${active[reviews.findIndex((r) => !r)]} returned nothing` }
    const all = reviews.flatMap((r) => r.findings)
    keepFollowUps(all)
    const claimed = all.filter((f) => isBlocking(f) && !rejected.has(key(f)))
    let blocking = claimed
    if (claimed.length > 0) {
      blocking = await refute(claimed, `refute-${labelFor('r' + rounds)}`, phaseName)
      if (!blocking) return { error: 'adversarial reviewer returned nothing' }
      for (const f of claimed) if (!blocking.includes(f)) rejected.add(key(f))
    }
    if (blocking.length === 0) {
      if (fullPass) return { rounds, fixed }
      active = kinds
      continue
    }
    if (rounds >= maxRounds) return { needsHuman: true, blocking, rounds, fixed }
    const res = await fix(fixLabelFor(rounds + 1), `Fix these review findings:\n${JSON.stringify(blocking, null, 2)}`)
    if (!res) return { error: 'implementer returned nothing during fix' }
    if (res.status === 'blocked') return { blocked: res.blockedReason || 'blocked during fix' }
    if (noNewCommit(res)) return { error: NO_COMMIT }
    lastHead = res.headSha
    fixed += blocking.length
    rounds += 1
    active = kinds.filter((k) => blocking.some((f) => f.reviewer === k))
  }
}

// resume: every task is already on the branch (a previous run stopped in CI/branch review)
if (!WT || !PLAN || (TASKS.length === 0 && !RESUME)) {
  return stop('error', { reason: 'uj-build needs args {worktree, plan, branch, tasks:[{id,title}]} (tasks may be [] only with resume: true)' })
}

for (const task of TASKS) {
  phase('Implement')
  const impl = await implement(task)
  if (!impl) return stop('error', { stoppedAt: task.id, reason: 'implementer returned nothing' })
  if (impl.status === 'blocked') return stop('blocked', { stoppedAt: task.id, reason: impl.blockedReason || 'blocked' })
  if (noNewCommit(impl)) return stop('error', { stoppedAt: task.id, reason: NO_COMMIT })
  // a gap means commits nobody reviewed
  if (lastHead && impl.baseSha !== lastHead) return stop('error', { stoppedAt: task.id, reason: `implementer baseSha ${impl.baseSha} is not the previous head ${lastHead}` })
  lastHead = impl.headSha

  const outcome = await reviewUntilClean({
    kinds: ['code', 'security'],
    range: `${impl.baseSha}..HEAD`,
    what: `plan task ${task.id}: ${task.title}`,
    labelFor: (k) => `review-${k}:t${task.id}`,
    phaseName: 'Review',
    maxRounds: MAX_ROUNDS,
    fixLabelFor: (n) => `fix-r${n}:t${task.id}`,
    context: READ_CONTEXT,
  })
  if (outcome.error) return stop('error', { stoppedAt: task.id, reason: outcome.error })
  if (outcome.blocked) return stop('blocked', { stoppedAt: task.id, reason: outcome.blocked })
  if (outcome.needsHuman) return stop('needs-human', { stoppedAt: task.id, blocking: outcome.blocking })
  results.push({ id: task.id, title: task.title, rounds: outcome.rounds, fixed: outcome.fixed, status: 'done' })
  log(`task ${task.id} done (${outcome.rounds} fix round(s))`)
}

phase('CI')
const runCi = (n) => call(
  `${CONTEXT}\n\nRun node scripts/ci-local.mjs --full in the worktree root and report.`,
  { label: `ci-full#${n}`, phase: 'CI', agentType: 'uj-ci-runner', schema: CI_SCHEMA },
)
let ci = await runCi(0)
for (let n = 1; ci && !ci.ok && n <= MAX_CI_ROUNDS; n++) {
  const res = await fix(`fix-ci#${n}`, `Full CI failed. Failures:\n${JSON.stringify(ci.failures, null, 2)}\nAlso read ci/last-run.json.`)
  if (!res) return stop('error', { reason: 'implementer returned nothing during CI fix', ci })
  if (res.status === 'blocked') return stop('blocked', { reason: res.blockedReason || 'implementer could not fix CI', ci })
  if (noNewCommit(res)) return stop('error', { reason: NO_COMMIT, ci })
  lastHead = res.headSha
  ci = await runCi(n)
}
if (!ci) return stop('error', { reason: 'ci-runner returned nothing' })
if (!ci.ok) return stop('needs-human', { reason: 'full CI still red', ci })

phase('Branch review')
const branch = await reviewUntilClean({
  kinds: ['code', 'security', 'tests', 'failures'],
  range: 'main...HEAD',
  what: 'the whole branch',
  labelFor: (k) => `branch-${k}`,
  phaseName: 'Branch review',
  maxRounds: 1,
  fixLabelFor: (n) => `fix-branch-r${n}`,
  context: BLIND_CONTEXT,
})
if (branch.error) return stop('error', { reason: branch.error, ci })
if (branch.blocked) return stop('blocked', { reason: branch.blocked, ci })
if (branch.needsHuman) return stop('needs-human', { reason: 'branch review still has blocking findings', blocking: branch.blocking, ci })

if (branch.rounds > 0) {
  ci = await runCi(99)
  if (!ci) return stop('error', { reason: 'ci-runner returned nothing after branch-review fixes' })
  if (!ci.ok) return stop('needs-human', { reason: 'full CI red after branch-review fixes', ci })
}

phase('Final gate')
const gate = await call(
  `${BLIND_CONTEXT}\n\nYou are READ-ONLY: do not edit files, stage, or commit anything.\nRun your final gate on branch ${A.branch || '(current)'} against main. Return headSha and exactly these items: ${GATE_ITEMS.join(', ')}.`,
  { label: 'final-gate', phase: 'Final gate', agentType: 'uj-final-gate', schema: GATE_SCHEMA },
)
if (!gate || !Array.isArray(gate.items)) return stop('error', { reason: 'final gate returned nothing', ci })
const missing = GATE_ITEMS.filter((n) => !gate.items.some((i) => i.item === n))
if (missing.length) return stop('error', { reason: `final gate skipped: ${missing.join(', ')}`, ci, gate })
// UNVERIFIED is not a pass: nobody proved that item
if (gate.items.some((i) => i.verdict !== 'PASS')) return stop('needs-human', { reason: 'final gate is not all PASS', ci, gate })

return stop('done', { ci, gate })
