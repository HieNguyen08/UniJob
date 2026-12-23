import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { git } from './git.mjs';

const IMAGE = 'ghcr.io/gitleaks/gitleaks:v8.21.2';
const LEAKS = 42; // --exit-code: tells findings apart from a scanner or git failure (exit 1)

/** 'clean' only when both the history scan and the file scan ran and passed. */
export function gitleaksStatus(results) {
  if (results.some((r) => !r.error && r.status === LEAKS)) return 'findings';
  return results.length === 2 && results.every((r) => !r.error && r.status === 0) ? 'clean' : 'error';
}

/**
 * Runs gitleaks over the commits in base..HEAD and over the current content of `files`.
 * The PR must not be able to configure the scanner: gitleaks reads .gitleaksignore from whatever it scans, so it
 * scans a bare clone and a renaming copy, never the working tree, with its config taken from outside both.
 * `bin` is the native binary, or null for Docker.
 */
export async function gitleaksScan({ root, base, files, bin, run }) {
  const work = mkdtempSync(join(tmpdir(), 'uj-scan-'));
  try {
    mkdirSync(join(work, 'trust'));
    mkdirSync(join(work, 'files'));
    writeFileSync(join(work, 'trust', 'gitleaks.toml'), '[extend]\nuseDefault = true\n');
    for (const f of files) {
      const to = join(work, 'files', basename(f) === '.gitleaksignore' ? `${f}.scanned` : f);
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(join(root, f), to);
    }
    const head = git(root, ['rev-parse', 'HEAD']);
    git(root, ['clone', '--quiet', '--bare', root, join(work, 'repo.git')]);

    const at = (p) => (bin ? join(work, p) : `/scan/${p}`);
    const command = bin ? `"${bin}"` : `docker run --rm -v "${work}:/scan" ${IMAGE}`;
    const flags = [
      `--config "${at('trust/gitleaks.toml')}"`,
      `--gitleaks-ignore-path "${at('trust')}"`,
      '--ignore-gitleaks-allow --no-banner --no-color --redact --verbose',
      `--exit-code ${LEAKS}`,
    ].join(' ');
    // --text and friends: .gitattributes must not hide content from the patch; merges are diffed too
    const log = `${base}..${head} --full-history --diff-merges=first-parent --text --no-ext-diff --no-textconv`;
    const history = await run(`${command} git "${at('repo.git')}" --log-opts="${log}" ${flags}`, work);
    const current = await run(`${command} dir "${at('files')}" ${flags}`, work);

    const results = [history, current];
    const describe = (label, r) => {
      const verdict = gitleaksStatus([r, r]);
      return verdict === 'clean' ? `${label}: clean` : `${label}: ${verdict} (${r.error?.message ?? `exit ${r.status}`})\n${r.tail}`;
    };
    return { status: gitleaksStatus(results), summary: `gitleaks ${describe('history', history)}\ngitleaks ${describe('files', current)}` };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
