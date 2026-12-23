#!/usr/bin/env node
// UniJob local CI: the only CI while the GitHub workflow is disabled. See CLAUDE.md "CI".
// Independent gates run in parallel (scripts/ci/schedule.mjs); UJ_CI_JOBS=1 forces one at a time.
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { budgetCheck, coveragePctByFile, coverageViolations, entryChunkFromHtml, findSecrets, findSecretsInPatch, functionsAffected, isShellSafePath, toRepoRelative } from './ci/checks.mjs';
import { changedFiles, git, mergeBase, repoRoot, workingTreeFingerprint } from './ci/git.mjs';
import { jobLimit, runTasks } from './ci/schedule.mjs';

const mode = process.argv.includes('--full') ? 'full' : 'quick';
const updateBudget = process.argv.includes('--update-budget');
// The repo (or worktree) this script belongs to, not process.cwd(): `node <wt>/scripts/ci-local.mjs` checks <wt>.
const root = repoRoot(dirname(fileURLToPath(import.meta.url)));
const web = join(root, 'unijob-web');
const fnDir = join(web, 'functions');
let fingerprint = workingTreeFingerprint(root);

const base = mode === 'full' ? mergeBase(root) : 'HEAD';
const changed = changedFiles(root, base).filter((f) => existsSync(join(root, f)));
const webChanged = changed.filter((f) => f.startsWith('unijob-web/')).map((f) => f.slice('unijob-web/'.length));
const webTs = webChanged.filter((f) => /\.(ts|tsx)$/.test(f));
const webSrc = webTs.filter((f) => f.startsWith('src/') || f.startsWith('tests/unit/'));
const toolingChanged = changed.some((f) => f.startsWith('scripts/') || f.startsWith('.claude/') || f.startsWith('tests/tooling/'));
const fnAffected = functionsAffected(changed);
const quote = (f) => `"${f}"`;
const unsafeFiles = (files) => files.filter((f) => !isShellSafePath(f));
const unsafeResult = (files) => ({ ok: false, summary: unsafeFiles(files).map((f) => `unsafe file name for shell: ${f}`).join('\n'), files: unsafeFiles(files) });

const RUN_TIMEOUT_MS = 15 * 60 * 1000;

function run(cmd, cwd = web) {
  return new Promise((resolve) => {
    const child = spawn(cmd, { cwd, shell: true, env: { ...process.env, FORCE_COLOR: '0', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = [];
    let error;
    child.stdout.on('data', (d) => chunks.push(d));
    child.stderr.on('data', (d) => chunks.push(d));
    const timer = setTimeout(() => {
      error = new Error(`timed out after ${RUN_TIMEOUT_MS / 60000} minutes`);
      // shell: true — on Windows kill() only ends cmd.exe, so end the whole tree
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
    }, RUN_TIMEOUT_MS);
    child.on('error', (e) => { error = e; });
    child.on('close', (status) => {
      clearTimeout(timer);
      const out = `${Buffer.concat(chunks).toString('utf8')}${error ? `\nspawn error: ${error.message}` : ''}`;
      resolve({ ok: status === 0 && !error, status, error, tail: out.trim().split('\n').slice(-40).join('\n') });
    });
  });
}

const tasks = [];
/** Declares a gate. `opts.after`: gates it needs finished first; `opts.lock`: gates that must not overlap. */
function gate(name, fn, opts = {}) {
  tasks.push({ name, ...opts, run: () => runGate(name, fn) });
}

async function runGate(name, fn) {
  const started = performance.now();
  let res;
  try {
    res = await fn();
  } catch (err) {
    res = { ok: false, summary: String(err?.stack ?? err) };
  }
  const entry = { name, ok: res.ok, skipped: Boolean(res.skipped), summary: res.summary ?? '', files: res.files ?? [], ms: Math.round(performance.now() - started) };
  if (res.gitleaks) entry.gitleaks = res.gitleaks;
  console.log(`${entry.ok ? 'PASS' : 'FAIL'}  ${name}${entry.skipped ? ' (skipped)' : ''}  ${entry.ms}ms`);
  if (!entry.ok) console.log(entry.summary.split('\n').map((l) => `      ${l}`).join('\n'));
  return entry;
}

console.log(`ci-local --${mode}  (${changed.length} changed files vs ${base.slice(0, 12)})`);

gate('typecheck', async () => {
  const r = await run('npx tsc -b');
  return { ok: r.ok, summary: r.tail };
});

gate('functions-typecheck', async () => {
  if (mode === 'quick' && !fnAffected) return { ok: true, skipped: true, summary: 'no functions changes' };
  // full also builds, proving the predeploy step emits lib/
  const r = await run(mode === 'full' ? 'npm run typecheck && npm run build' : 'npm run typecheck', fnDir);
  return { ok: r.ok, summary: r.tail };
});

gate('lint', async () => {
  if (mode === 'quick' && webTs.length === 0) return { ok: true, skipped: true, summary: 'no changed TS files' };
  if (mode === 'quick' && unsafeFiles(webTs).length) return unsafeResult(webTs);
  const r = await run(mode === 'full' ? 'npx eslint .' : `npx eslint ${webTs.map(quote).join(' ')}`);
  return { ok: r.ok, summary: r.tail, files: webTs };
});

gate('unit-tests', async () => {
  if (mode === 'quick') {
    if (webSrc.length === 0) return { ok: true, skipped: true, summary: 'no changed src or unit test files' };
    if (unsafeFiles(webSrc).length) return unsafeResult(webSrc);
    const r = await run(`npx vitest related --run --project unit --passWithNoTests ${webSrc.map(quote).join(' ')}`);
    return { ok: r.ok, summary: r.tail, files: webSrc };
  }
  const r = await run('npx vitest run --project unit --coverage');
  return { ok: r.ok, summary: r.tail };
});

gate('functions-tests', async () => {
  if (mode === 'quick') {
    if (!fnAffected) return { ok: true, skipped: true, summary: 'no functions changes' };
    // unit project only: emulator tests need Java and a ~10 s emulator boot, so they run in --full
    const r = await run('npm test', fnDir);
    return { ok: r.ok, summary: `unit only; emulator tests run in --full\n${r.tail}` };
  }
  const r = await run('npm run test:functions'); // in unijob-web: Firestore emulator + all projects + coverage
  return { ok: r.ok, summary: r.tail };
}, { lock: 'emulator' });

gate('tooling-tests', async () => {
  if (mode === 'quick' && !toolingChanged) return { ok: true, skipped: true, summary: 'no tooling changes' };
  const r = await run('node --test "tests/tooling/**/*.test.mjs"', root);
  return { ok: r.ok, summary: r.tail };
});

if (mode === 'full') {
  gate('coverage', async () => {
    const summaryPaths = [join(web, 'coverage', 'coverage-summary.json'), join(fnDir, 'coverage', 'coverage-summary.json')];
    const missing = summaryPaths.filter((p) => !existsSync(p));
    if (missing.length) return { ok: false, summary: `${missing.map((p) => toRepoRelative(p, root)).join(', ')} missing — did unit-tests or functions-tests fail?` };
    const pct = coveragePctByFile(summaryPaths.map((p) => JSON.parse(readFileSync(p, 'utf8'))), root);
    const legacy = JSON.parse(readFileSync(join(root, 'ci', 'coverage-legacy.json'), 'utf8'));
    const bad = coverageViolations(changed, pct, legacy);
    return {
      ok: bad.length === 0,
      summary: bad.length ? bad.map((b) => `${b.file}: ${b.pct}% < 70%`).join('\n') : 'changed in-scope files meet 70% lines',
      files: bad.map((b) => b.file),
    };
  }, { after: ['unit-tests', 'functions-tests'] });

  gate('rules-tests', async () => {
    const r = await run('npx firebase emulators:exec --only firestore,storage --project demo-unijob "npx vitest run --project rules"');
    return { ok: r.ok, summary: r.tail };
  }, { lock: 'emulator' });

  gate('build', async () => {
    const r = await run('npx vite build');
    return { ok: r.ok, summary: r.tail };
  });

  gate('bundle-budget', async () => {
    const assets = join(web, 'dist', 'assets');
    const htmlPath = join(web, 'dist', 'index.html');
    const entry = existsSync(htmlPath) ? entryChunkFromHtml(readFileSync(htmlPath, 'utf8')) : null;
    if (!entry || !existsSync(join(assets, entry))) return { ok: false, summary: 'entry chunk not found via dist/index.html module script — did build fail?' };
    const bytes = gzipSync(readFileSync(join(assets, entry))).length;
    const budgetPath = join(root, 'ci', 'budget.json');
    if (updateBudget) writeFileSync(budgetPath, `${JSON.stringify({ entryGzipBytes: bytes }, null, 2)}\n`);
    const { entryGzipBytes } = JSON.parse(readFileSync(budgetPath, 'utf8'));
    const { ok, limit } = budgetCheck(bytes, entryGzipBytes);
    return { ok, summary: `entry gzip ${bytes} B (baseline ${entryGzipBytes} B, limit ${limit} B)` };
  }, { after: ['build'] });

  gate('npm-audit', async () => {
    const [webAudit, fnAudit] = await Promise.all([
      run('npm audit --omit=dev --audit-level=high'),
      run('npm audit --omit=dev --audit-level=high', fnDir),
    ]);
    return { ok: webAudit.ok && fnAudit.ok, summary: `web:
${webAudit.tail}
functions:
${fnAudit.tail}` };
  });

  gate('secret-scan', async () => {
    const scannable = changed.filter((f) => statSync(join(root, f)).size < 1_000_000);
    const tooBig = changed.filter((f) => !scannable.includes(f));
    const hits = [];
    for (const f of scannable) {
      for (const name of findSecrets(readFileSync(join(root, f), 'utf8'))) hits.push(`${f}: ${name}`);
    }
    // History: a secret added in one commit and removed in a later one still lands in remote history.
    const patch = git(root, ['log', '-p', '--format=', `${base}..HEAD`]);
    for (const h of findSecretsInPatch(patch)) hits.push(`history: ${h.name}`);
    let gitleaks = 'gitleaks skipped (no gitleaks binary, docker unavailable)';
    let gitleaksStatus = 'skipped'; // scripts/ci/merge-gate.mjs merges only on 'clean'
    const native = process.env.UJ_GITLEAKS || 'gitleaks';
    const works = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore', timeout: 10_000 }).status === 0;
    const hasNative = works(native, ['version']);
    const available = hasNative || works('docker', ['info']);
    if (!available && process.env.GITHUB_ACTIONS === 'true') {
      hits.push('gitleaks required in CI (docker unavailable)');
      gitleaks = 'gitleaks required in CI but docker is unavailable';
    }
    if (available && scannable.length === 0) {
      gitleaks = 'gitleaks: nothing to scan';
      gitleaksStatus = 'clean';
    }
    if (available && scannable.length > 0) {
      const scanDir = mkdtempSync(join(tmpdir(), 'uj-scan-'));
      try {
        for (const f of scannable) {
          mkdirSync(dirname(join(scanDir, f)), { recursive: true });
          copyFileSync(join(root, f), join(scanDir, f));
        }
        const r = await run(
          hasNative
            ? `"${native}" dir "${scanDir}" --no-banner --redact`
            : `docker run --rm -v "${scanDir}:/scan" ghcr.io/gitleaks/gitleaks:v8.21.2 dir /scan --no-banner --redact`,
          root,
        );
        if (r.ok) {
          gitleaks = 'gitleaks: clean';
          gitleaksStatus = 'clean';
        } else if (r.error || [125, 126, 127].includes(r.status)) {
          gitleaks = `gitleaks could not run: ${r.error?.message ?? `exit ${r.status}`}\n${r.tail}`;
          gitleaksStatus = 'error';
          hits.push('gitleaks: could not run');
        } else {
          gitleaks = `gitleaks findings:\n${r.tail}`;
          gitleaksStatus = 'findings';
          hits.push('gitleaks: findings');
        }
      } finally {
        rmSync(scanDir, { recursive: true, force: true });
      }
    }
    return { ok: hits.length === 0, gitleaks: gitleaksStatus, summary: [...hits, gitleaks, ...(tooBig.length ? [`skipped (>=1 MB): ${tooBig.join(', ')}`] : [])].join('\n'), files: hits.map((h) => h.split(':')[0]) };
  });
}

const limit = jobLimit();
console.log(`running ${tasks.length} gates, up to ${limit} at once`);
const gates = await runTasks(tasks, limit);

if (updateBudget) fingerprint = workingTreeFingerprint(root); // budget.json itself changed
const ok = gates.every((g) => g.ok);
mkdirSync(join(root, 'ci'), { recursive: true });
writeFileSync(
  join(root, 'ci', 'last-run.json'),
  `${JSON.stringify({ mode, fingerprint, ok, finishedAt: new Date().toISOString(), gates }, null, 2)}\n`,
);
console.log(ok ? `\nci-local --${mode}: ALL GREEN` : `\nci-local --${mode}: FAILED — details in ci/last-run.json`);
process.exit(ok ? 0 : 1);
