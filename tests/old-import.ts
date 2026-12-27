/**
 * The import that an older importer made, by that importer itself: its last commit is taken out of git into the gitignored
 * `.opensinnoh-cache/`, runs once, and is deleted. What it made is kept there per ROM and version, for as long as
 * there is an upgrade step from that version (packages/app/src/import-upgrades.ts).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deserialize } from 'node:v8';
import { UPGRADES, type Upgrade } from '../packages/app/src/import-upgrades.ts';
import { ROM, romSha1 } from './rom.ts';

const REPO = join(import.meta.dirname, '..');
const ROOT = join(REPO, '.opensinnoh-cache/old-imports');
const VERSIONS = 'packages/app/src/importer.ts';
const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 28 }).trim();

/** The last commit whose importer has `version`: this one while the bump is not committed, else the one before the bump. */
function commitOf(version: string): string {
  if (git('show', `HEAD:${VERSIONS}`).includes(`'${version}'`)) return git('rev-parse', 'HEAD');
  const bump = git('log', '-1', '--format=%H', `-S'${version}'`, '--', VERSIONS);
  if (!bump) throw new Error(`no commit had the importer ${version} (a shallow clone?)`);
  return git('rev-parse', `${bump}^`);
}

/** Runs in the old tree: the whole import as the app stores it, [path, bytes] each. */
const RUN = `
import { readFileSync, writeFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { importPlatinum } from './packages/importer/src/index.ts';
const [rom, out] = process.argv.slice(2);
const { pack, assets } = await importPlatinum(new Uint8Array(readFileSync(rom)), () => {}, {});
writeFileSync(out, serialize([['@pack-data.json', new TextEncoder().encode(JSON.stringify(pack))], ...assets]));
`;

/** What the importer `version` stored of this run's Platinum ROM. */
export function oldImport(version: string): [string, Uint8Array][] {
  const steps: readonly Upgrade[] = UPGRADES;
  const file = join(ROOT, `${romSha1().slice(0, 12)}-${version}.v8`);
  if (!existsSync(file)) {
    mkdirSync(ROOT, { recursive: true });
    for (const old of readdirSync(ROOT)) if (!steps.some((s) => old.endsWith(`-${s.from}.v8`))) rmSync(join(ROOT, old), { recursive: true, force: true });
    const commit = commitOf(version);
    const tree = join(ROOT, `tree-${process.pid}`);
    mkdirSync(tree);
    try {
      execFileSync('tar', ['-x', '-C', tree], { input: execFileSync('git', ['archive', commit], { cwd: REPO, maxBuffer: 1 << 30 }) });
      execFileSync('pnpm', ['install', '--prefer-offline', '--frozen-lockfile', '--ignore-scripts', '--filter', '@opensinnoh/importer...'], { cwd: tree });
      writeFileSync(join(tree, 'run.mts'), RUN);
      execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), 'run.mts', resolve(ROM!), `${file}.tmp`], { cwd: tree });
      renameSync(`${file}.tmp`, file);
      console.log(`old import: ${version} of ${commit.slice(0, 10)} → ${file}`);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  }
  return deserialize(readFileSync(file)) as [string, Uint8Array][];
}
