/** `--compare`: the same film made by another commit, in a worktree of its own that goes when the film is done. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { constants, cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { REPO_ROOT } from '../../packages/cli/src/browser.ts';
import type { FilmOptions } from './options.ts';

/** This checkout's tool films there too, so both films are made the same way. */
const TOOL = ['tools/film', 'tools/browser.ts'];
/** The imported ROM and the story's saves: copied (a clone where the disk can), so the other commit does not make them again. */
const CACHES = ['.opensinnoh-cache/tests', '.opensinnoh-cache/story'];

const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** What the tool films with and does not bring along: a commit from before it (23 December 2026) cannot be filmed. */
const RUNNER = 'tests/browser/replay.ts';

/** The commit a ref names; fails for anything else, and for one that is too old. */
export function commitOf(ref: string): string {
  const commit = git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`);
  if (!git('ls-tree', '--name-only', commit, RUNNER)) throw new Error(`--compare ${ref}: that commit is from before ${RUNNER}, which the film needs`);
  return commit;
}

/** Runs a command to its end; `onChild` gets it, so an interrupted film can stop it. */
function run(command: string, args: string[], cwd: string, onChild: (child: ChildProcess) => void, env = process.env): Promise<void> {
  return new Promise((done, failed) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    onChild(child);
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d));
    child.stderr.on('data', (d: Buffer) => (out += d));
    child.on('error', failed);
    child.on('close', (code) => (code === 0 ? done() : failed(new Error(`${command} ${args.join(' ')} failed (${code}) in ${cwd}:\n${out.trim()}`))));
  });
}

export async function filmCommit(commit: string, options: FilmOptions, out: string, onCleanup: (f: () => Promise<void> | void) => void): Promise<void> {
  const tree = join(REPO_ROOT, '.opensinnoh-cache/film', `${commit.slice(0, 10)}-${process.pid}`);
  mkdirSync(dirname(tree), { recursive: true });
  git('worktree', 'add', '--detach', tree, commit);
  onCleanup(() => void git('worktree', 'remove', '--force', tree));
  let child: ChildProcess | undefined;
  // It cleans up after itself; the worktree goes once it has ended.
  onCleanup(() => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    return new Promise<void>((r) => child!.on('close', () => r()));
  });
  const mine = (c: ChildProcess) => (child = c);
  await run('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], tree, mine);
  for (const path of TOOL) {
    rmSync(join(tree, path), { recursive: true, force: true });
    cpSync(join(REPO_ROOT, path), join(tree, path), { recursive: true });
  }
  for (const path of CACHES) if (existsSync(join(REPO_ROOT, path))) cpSync(join(REPO_ROOT, path), join(tree, path), { recursive: true, mode: constants.COPYFILE_FICLONE });
  // A replay of this checkout plays in that one (its pack and its `from` replays are that commit's); any other from where it is.
  let replay = resolve(options.replay);
  const inside = relative(REPO_ROOT, replay);
  if (!inside.startsWith('..')) {
    mkdirSync(dirname(join(tree, inside)), { recursive: true });
    cpSync(replay, join(tree, inside));
    replay = join(tree, inside);
  }
  const from = options.from !== undefined && existsSync(options.from) ? resolve(options.from) : options.from;
  const args = [replay, ...options.views.flatMap((v) => ['--view', v]), '--look', options.look, ...(options.angled ? ['--angled'] : []), '--menus', options.menus, ...(from === undefined ? [] : ['--from', from]), ...(options.shot ? ['--shot'] : []), '--out', out];
  const rom = process.env.OPENSINNOH_NDS_ROM;
  await run(process.execPath, ['--import', 'tsx', 'tools/film/index.ts', ...args], tree, mine, { ...process.env, ...(rom ? { OPENSINNOH_NDS_ROM: resolve(rom) } : {}) });
}
