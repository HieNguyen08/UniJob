import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { gitleaksScan, gitleaksStatus } from '../../../scripts/ci/gitleaks.mjs';

const pass = { status: 0 };
const leak = { status: 42 };
const broke = { status: 1 };

for (const [name, results, expected] of [
  ['both scans pass', [pass, pass], 'clean'],
  ['history finds a secret', [leak, pass], 'findings'],
  ['file scan finds a secret', [pass, leak], 'findings'],
  ['a finding outranks an error', [broke, leak], 'findings'],
  ['one scan fails', [pass, broke], 'error'],
  ['one scan cannot start', [{ status: 0, error: new Error('timeout') }, pass], 'error'],
  ['only one scan ran', [pass], 'error'],
  ['no scan ran', [], 'error'],
]) {
  test(`gitleaksStatus: ${name} -> ${expected}`, () => assert.equal(gitleaksStatus(results), expected));
}

const native = process.env.UJ_GITLEAKS || 'gitleaks';
const available = spawnSync(native, ['version'], { stdio: 'ignore' }).status === 0;

describe('gitleaksScan with the real binary', { skip: !available && 'no gitleaks binary' }, () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'uj gitleaks '));
  after(() => rmSync(sandbox, { recursive: true, force: true }));

  // Assembled at run time so that no scanner flags this file.
  const fake = () => ['gh', 'p_', 'q7Rk2LmX9vTb4NcW', '8sHd3FgJ6pZy1AeU5oQi'].join('');
  const run = async (cmd, cwd) => {
    const r = spawnSync(cmd, { cwd, shell: true, encoding: 'utf8' });
    return { status: r.status, error: r.error, tail: `${r.stdout}${r.stderr}` };
  };

  let n = 0;
  /** A repo with one base commit, checked out in a linked worktree (so `.git` is a file) under a path with a space. */
  function branch() {
    const main = join(sandbox, `main ${++n}`);
    const root = join(sandbox, `work tree ${n}`);
    mkdirSync(main);
    const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim();
    git(main, 'init', '-q', '-b', 'main');
    writeFileSync(join(main, 'readme.txt'), 'hello\n');
    git(main, 'add', '-A');
    git(main, 'commit', '-qm', 'base');
    git(main, 'worktree', 'add', '-q', '-b', 'topic', root);
    const base = git(root, 'rev-parse', 'HEAD');
    const commit = (files) => {
      for (const [f, text] of Object.entries(files)) {
        if (text === null) rmSync(join(root, f));
        else writeFileSync(join(root, f), text);
      }
      git(root, 'add', '-A');
      git(root, 'commit', '-qm', 'change');
      return git(root, 'rev-parse', 'HEAD');
    };
    const scan = (files, from = base) => gitleaksScan({ root, base: from, files, bin: native, run });
    return { root, base, git: (...args) => git(root, ...args), commit, scan };
  }

  test('a harmless branch is clean', async () => {
    const b = branch();
    b.commit({ 'a.txt': 'nothing here\n' });
    const r = await b.scan(['a.txt']);
    assert.equal(r.status, 'clean', r.summary);
  });

  test('finds a secret added and then removed inside the branch', async () => {
    const b = branch();
    b.commit({ 'a.txt': `t = "${fake()}"\n` });
    b.commit({ 'a.txt': null });
    assert.equal((await b.scan([])).status, 'findings');
  });

  test('finds a removed secret in a file git treats as binary', async () => {
    const b = branch();
    b.commit({ 'a.dat': `\0\nt = "${fake()}"\n` });
    b.commit({ 'a.dat': null });
    assert.equal((await b.scan([])).status, 'findings');
  });

  test('finds a secret that only ever existed in a merge commit', async () => {
    const b = branch();
    b.git('checkout', '-q', '-b', 'side');
    b.commit({ 'side.txt': 'side\n' });
    b.git('checkout', '-q', 'topic');
    b.git('merge', '-q', '--no-ff', '--no-commit', 'side');
    b.commit({ 'a.txt': `t = "${fake()}"\n` });
    b.commit({ 'a.txt': null });
    assert.equal((await b.scan([])).status, 'findings');
  });

  test('finds a secret in an uncommitted file of 1 MB or more', async () => {
    const b = branch();
    writeFileSync(join(b.root, 'big.txt'), 'filler line\n'.repeat(100_000));
    appendFileSync(join(b.root, 'big.txt'), `t = "${fake()}"\n`);
    assert.equal((await b.scan(['big.txt'])).status, 'findings');
  });

  test('the branch cannot switch the scanner off', async () => {
    const b = branch();
    const first = b.commit({ 'a.txt': `t = "${fake()}" # gitleaks:allow\n` });
    const ignore = `${first}:a.txt:github-pat:1\n`;
    const config = '[extend]\nuseDefault = true\n[allowlist]\nregexes = [\'\'\'.*\'\'\']\n';
    b.commit({ '.gitleaksignore': ignore, '.gitleaks.toml': config, '.gitattributes': '*.txt -diff\n' });
    const r = await b.scan(['a.txt', '.gitleaksignore', '.gitleaks.toml', '.gitattributes']);
    assert.equal(r.status, 'findings', r.summary);
    assert.match(r.summary, /history: findings/);
    assert.match(r.summary, /files: findings/);
    assert.ok(!r.summary.includes(fake()), 'findings must be redacted');
  });

  test('a history scan that cannot run is not clean', async () => {
    const b = branch();
    b.commit({ 'a.txt': 'nothing here\n' });
    assert.equal((await b.scan(['a.txt'], '0'.repeat(40))).status, 'error');
  });
});

// The container mounts the scan at /scan: paths there are predictable, so an ignore file from the PR would match.
test('gitleaksScan in Docker: container paths, and no .gitleaksignore among the scanned files', async () => {
  const root = mkdtempSync(join(tmpdir(), 'uj gitleaks docker '));
  try {
    const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: root, encoding: 'utf8' });
    git('init', '-q');
    writeFileSync(join(root, '.gitleaksignore'), 'x\n');
    git('add', '-A');
    git('commit', '-qm', 'base');
    const commands = [];
    let scanned;
    const run = async (cmd, work) => {
      commands.push(cmd);
      scanned = readdirSync(join(work, 'files'));
      return { status: 0 };
    };
    const r = await gitleaksScan({ root, base: 'HEAD', files: ['.gitleaksignore'], bin: null, run });
    assert.equal(r.status, 'clean');
    assert.deepEqual(scanned, ['.gitleaksignore.scanned']);
    assert.match(commands[0], /^docker run --rm -v "[^"]+:\/scan" \S+ git "\/scan\/repo\.git" /);
    assert.match(commands[1], / dir "\/scan\/files" --config "\/scan\/trust\/gitleaks\.toml" /);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
