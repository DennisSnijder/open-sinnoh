/**
 * The saves the releases wrote, each made by that release's own code out of git: it imports the ROM, plays all of its own
 * ROM replays (the story from a new game to the post-game, and every system beside it), and with HeartGold's ROM its Johto
 * and a mod, and saves on the way. They stay in the gitignored `.opensinnoh-cache/old-saves/`: a tag never changes,
 * so each release is played once per ROM. tests/integration/releases.old-saves.test.ts loads them.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deserialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { runInOldTree } from './old-tree.ts';
import { ROM, romSha1 } from './rom.ts';

const REPO = join(import.meta.dirname, '..');
const ROOT = join(REPO, '.opensinnoh-cache/old-saves');
const HGSS = process.env.OPENSINNOH_HGSS_ROM;
/** What writes and reads a save: releases that have the same of all of it stand for each other. */
const SAVE_CODE = ['packages/game/src/save.ts', 'packages/game/src/save-schema.ts', 'packages/game/src/save-migrations.ts', 'packages/contracts/src/state.ts', 'packages/core/src/pokemon.ts'];
const git = (...args: string[]) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

export interface OldSave {
  /** The packs beside Platinum: none, or the HeartGold add-on with Johto or with a mod (the Fogbound Valley). */
  set: 'platinum' | 'johto' | 'mod';
  /** The replay it was written in, and at which tick. */
  replay: string;
  tick: number;
  /** The replay's end; the others are places on the way, as the suspend point keeps them. */
  end: boolean;
  /** Of an end: a step was possible from there in that version (a test may stage its scene in a wall). */
  walks?: boolean;
  /** The save file's JSON. */
  save: string;
}
export interface OldSaves {
  saves: OldSave[];
  /** Replays that stopped in that release's own hands, with why: what they had saved by then counts. */
  stopped: string[];
}

/** A release, and the ones after it with the same save code. */
export interface Release {
  tag: string;
  same: string[];
}

/** The public betas that differ in how they save, oldest first; `OPENSINNOH_OLD_SAVES`: `all` of them, or the tags to test. */
export function releases(): Release[] {
  const asked = process.env.OPENSINNOH_OLD_SAVES;
  const tags = git('tag', '--list', 'v*-beta', '--sort=version:refname').split('\n').filter(Boolean);
  if (!tags.length) throw new Error('no release tags (a shallow clone? git fetch --tags)');
  if (asked && asked !== 'all') return asked.split(',').map((tag) => ({ tag, same: [] }));
  if (asked) return tags.map((tag) => ({ tag, same: [] }));
  const out: (Release & { code: string })[] = [];
  for (const tag of tags) {
    const code = git('ls-tree', tag, '--', ...SAVE_CODE);
    if (out.at(-1)?.code === code) out.at(-1)!.same.push(tag);
    else out.push({ tag, same: [], code });
  }
  return out;
}

/** Runs in the old tree, on that version's API: arguments the Platinum ROM, where to write, and HeartGold's ROM or nothing. */
const RUN = String.raw`
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { gzipSync } from 'node:zlib';
import { parseReplay, readPackFolder } from './packages/core/src/index.ts';
import { CountingStubLog, createGame, gameDriver, runReplay } from './packages/game/src/index.ts';
import { createWorld } from './packages/world/src/index.ts';
import { createScriptRunner } from './packages/vm/src/index.ts';
import { createBattle } from './packages/battle/src/index.ts';
import { createApp } from './packages/menus/src/index.ts';
const [rom, out, hgss] = process.argv.slice(2);
/** Ticks between two saves on the way. */
const EVERY = 5000;
const saves = [], stopped = [];
const here = (p) => new URL(p, import.meta.url);
const modPack = (name) => readPackFolder((p) => (existsSync(here('packs/' + name + '/' + p)) ? readFileSync(here('packs/' + name + '/' + p), 'utf8') : undefined), 'packs/' + name);
// Its own tests' import, which also makes the HeartGold add-on's where that version has one.
process.env.OPENSINNOH_NDS_ROM = rom;
if (hgss) process.env.OPENSINNOH_HGSS_ROM = hgss;
else delete process.env.OPENSINNOH_HGSS_ROM;
const own = await import('./tests/rom.ts');
await own.prepareRomCache();
const { pack } = own.romSlice();

/** Whether a step in some direction is possible. */
function walks(game) {
  const at = () => JSON.stringify([game.state.player.zone, game.state.player.x, game.state.player.z]);
  for (let i = 0; i < 600 && !game.canSave(); i++) game.tick();
  const stood = at();
  for (const way of ['down', 'up', 'left', 'right']) {
    game.press(way);
    for (let i = 0; i < 40 && at() === stood; i++) game.tick();
    game.release(way);
    if (at() !== stood) return true;
  }
  return false;
}

/** Plays 'files' of 'dir' (and their parents); 'texts': replays of our own; 'ends': saves to start from. Its ends. */
async function playAll(set, packs, dir, files, texts = {}, ends = new Map()) {
  const text = (file) => texts[file] ?? readFileSync(here(dir + file), 'utf8');
  const path = (file, base) => (base?.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) + file : file).replace(/[^/]+\/\.\.\//g, '');
  const resolve = (file, base) => ({ name: path(file, base), text: text(path(file, base)) });
  const played = new Set(ends.keys());
  async function play(file) {
    if (played.has(file)) return;
    played.add(file);
    // As that version's tests: a story chapter, or a scene staged from one, starts from the save before it.
    let body = text(file), start;
    const replay = parseReplay(body);
    const first = replay.lines[0];
    const reload = first?.action.type === 'reload' && first.at.after === 0;
    if (replay.from && (replay.setup.length || reload || set === 'johto')) {
      const parent = path(replay.from.file, file);
      await play(parent);
      start = ends.get(parent);
      if (start === undefined) return void stopped.push(set + ' ' + file + ': no end of ' + parent);
      const lines = body.split('\n');
      lines[replay.from.line - 1] = '';
      if (reload && !replay.setup.length) lines[first.line - 1] = '';
      body = lines.join('\n');
    }
    const game = createGame({ packs, createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });
    const keep = (end, save) => saves.push({ set, replay: file, tick: game.state.tick, end, save });
    const tick = game.tick.bind(game);
    let since = 0;
    game.tick = () => {
      tick();
      if (++since < EVERY || !game.canSave()) return;
      since = 0;
      keep(false, JSON.stringify(game.save()));
    };
    const base = gameDriver(game);
    let last;
    const driver = {
      ...base,
      async reset(seed) {
        await base.reset(seed);
        // Its systems' tests let wild Pokémon flee, unless the replay says otherwise.
        if (/^sys-/.test(file)) game.wildBattles = 'flee';
        if (start === undefined) return;
        const { date, hour, minute } = JSON.parse(start).state.gameTime.now;
        await base.setClock(date, String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0'));
        await base.load(start);
        for (let i = 0; set === 'johto' && i < 300 && !game.canSave(); i++) tick();
      },
      save: () => (last = base.save()),
    };
    const result = await runReplay(driver, body, { registries: game.registries, seed: 1, repeat: false, name: file, resolve });
    if (!result.ok) return void stopped.push(set + ' ' + file + ': ' + result.error);
    if (last === undefined) return;
    ends.set(file, last);
    keep(true, last);
    saves.at(-1).walks = walks(game);
  }
  for (const file of files) await play(file);
  return ends;
}

const STORY = 'tests/rom-replays/', JOHTO = 'tests/johto-replays/';
const replays = (dir) => readdirSync(here(dir)).filter((f) => f.endsWith('.replay'));
const ends = await playAll('platinum', [pack], STORY, replays(STORY));

// The packs that need the HeartGold add-on: Johto, and a mod (the Fogbound Valley).
if (hgss && existsSync(here(JOHTO))) {
  const { prepareHgssCache } = await import('./tests/hgss-rom.ts');
  await prepareHgssCache();
  const { johtoSlice, johtoPack } = await import('./tests/johto-rom.ts');
  await playAll('johto', [pack, johtoSlice(), johtoPack()], JOHTO, replays(JOHTO));
  // A finished game goes to the elder on Route 210, who sends the player into the valley with its Compass.
  const elder = ['from cp24.replay', 'warp platinum:MAP_HEADER_ROUTE_210_NORTH 548 525 left', '+0 wild flee', 'until idle', '+1 press a', '+1 release a', 'advance text', 'until yesno', '+1 press a', '+1 release a', 'advance text', 'until idle', '+0 assert map fogbound-valley:MISTWARD_PATH'];
  await playAll('mod', [pack, johtoSlice(), modPack('fogbound-valley')], STORY, ['elder.replay'], { 'elder.replay': elder.join('\n') + '\n' }, new Map(ends));
}
writeFileSync(out, gzipSync(serialize({ saves, stopped })));
`;

/** What `tag` saved of this run's Platinum ROM, made now when it is not kept yet. */
export async function oldSaves(tag: string): Promise<OldSaves> {
  const file = join(ROOT, `${romSha1().slice(0, 12)}-${tag}${HGSS ? '-johto' : ''}-${createHash('sha1').update(RUN).digest('hex').slice(0, 8)}.v8.gz`);
  if (!existsSync(file)) {
    mkdirSync(ROOT, { recursive: true });
    const t0 = Date.now();
    await runInOldTree(tag, [], RUN, [resolve(ROM!), `${file}.tmp`, ...(HGSS ? [resolve(HGSS)] : [])]);
    renameSync(`${file}.tmp`, file);
    console.log(`old saves: ${tag} played in ${Math.round((Date.now() - t0) / 1000)} s → ${file}`);
  }
  return deserialize(gunzipSync(readFileSync(file))) as OldSaves;
}
