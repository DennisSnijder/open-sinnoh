/** Runs a script inside an older version of this repository: taken out of git into the gitignored `.opensinnoh-cache/`, and deleted after. */
import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const REPO = join(import.meta.dirname, '..');
const CACHE = join(REPO, '.opensinnoh-cache');

/** `script` (TypeScript, at the root of `commit`'s tree) with `args`; `packages`: pnpm's filters for what it needs, everything when empty. */
export async function runInOldTree(commit: string, packages: readonly string[], script: string, args: readonly string[]): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  const tree = mkdtempSync(join(CACHE, 'old-tree-'));
  try {
    execFileSync('tar', ['-x', '-C', tree], { input: execFileSync('git', ['archive', commit], { cwd: REPO, maxBuffer: 1 << 30 }) });
    await run('pnpm', ['install', '--prefer-offline', '--frozen-lockfile', '--ignore-scripts', ...packages.flatMap((p) => ['--filter', p])], { cwd: tree });
    writeFileSync(join(tree, 'run.mts'), script);
    await run(process.execPath, ['--import', import.meta.resolve('tsx'), 'run.mts', ...args], { cwd: tree, maxBuffer: 1 << 28 });
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
}
