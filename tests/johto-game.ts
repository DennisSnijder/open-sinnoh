/** What the Johto ROM tests share (tests/integration/johto-*.rom.test.ts): a game with Johto, its replays, a talk sweep. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import type { AudioCommand, GameState } from '@opensinnoh/contracts';
import { parseReplay, type Id, type PackData, type ReplayLine } from '@opensinnoh/core';
import { CountingStubLog, createGame, gameDriver, SAVE_SCHEMA_VERSION, type Game, type ReplayResult } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { spawnPoint } from '../packages/cli/src/sweep.ts';
import { hgssImport } from './hgss-rom.ts';
import { anchorDir, engineKey, readAnchor, type Anchor } from './integration/anchor-key.ts';
import { anchoredDriver, saveHash, writeAnchor } from './integration/checkpoints-anchors.ts';
import { johtoPack, johtoSlice } from './johto-rom.ts';
import { runReplay } from './replay.ts';
import { romCacheDir, romSlice } from './rom.ts';
import { SOAK } from './soak.ts';

const dir = join(import.meta.dirname, 'johto-replays');
export const readJohtoReplay = (file: string): string => readFileSync(join(dir, file), 'utf8');
export const resolveJohtoReplay = (file: string) => ({ name: file, text: readJohtoReplay(file) });

let packs: { platinum: PackData; hgss: PackData; johto: PackData } | undefined;
/** Platinum's slice, the add-on's and the expansion, loaded once per test file. */
export const johtoPacks = () => (packs ??= { platinum: romSlice().pack, hgss: johtoSlice(), johto: johtoPack() });

export function johtoGame(seed: number, use: PackData[] = Object.values(johtoPacks()), audio?: { send(c: AudioCommand): void }): Game {
  return createGame({ packs: use, createWorld, createScriptRunner, createBattle, createApp, seed, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z', ...(audio ? { audio } : {}) });
}

/** Plays a replay; the battles' enemy levels and the music started while each is up, by battle. `look` sees the game before each line. */
export async function playJohto(file: string, seed: number, look?: (game: Game) => void) {
  const started: Id[] = [];
  const game = johtoGame(seed, undefined, { send: (c) => void (c.op === 'start' && started.push(c.seq)) });
  const battles: { levels: number[]; species: Id[]; music: Id[] }[] = [];
  let open: (typeof battles)[number] | null = null;
  const beforeLine = (_line: ReplayLine) => {
    look?.(game);
    const b = game.snapshot().battle;
    if (!b) return void (open = null);
    if (!open) battles.push((open = { levels: [], species: [], music: [...started.slice(-3)] }));
    for (const x of b.battlers) {
      if (x.side !== 'enemy' || open.species.includes(x.species)) continue;
      open.levels.push(x.level);
      open.species.push(x.species);
    }
  };
  const result = await playChained(game, file, seed, { beforeLine });
  return { game, result, battles, started };
}

/**
 * The stubs a replay met: `own` in the gate, which plays only its part of the chain (`playChained`), and `chain` in the
 * soak, which plays all of it. Without `own` the gate only refuses a stub the chain does not list.
 */
export function expectJohtoStubs(game: Game, chain: readonly string[], own?: readonly string[]): void {
  // Which moves a foe picks depends on the seed: a move animation's known gap (docs/research/move-animations.md) is no script stub.
  const met = game.log.report().map((s) => s.key).filter((key) => key !== 'anim:shake-bg:base').sort();
  if (SOAK || own) expect(met).toEqual(SOAK ? chain : own);
  else expect(met.filter((key) => !chain.includes(key))).toEqual([]);
}

/**
 * Plays `file` in `game`. The gate starts it at the save its `from` replay ended with (`johtoEnd`), as the story's
 * checkpoints do (integration/checkpoints-anchors.ts), and keeps the save it ends with for the replay after it. The
 * soak plays the whole chain from a new game.
 */
async function playChained(game: Game, file: string, seed: number, options: { beforeLine?: (line: ReplayLine) => void } = {}): Promise<ReplayResult> {
  const text = readJohtoReplay(file);
  const run = { ...options, registries: game.registries, seed, name: file, resolve: resolveJohtoReplay };
  const base = gameDriver(game);
  // The runner's round trip saves last, at the replay's end.
  let end: string | undefined;
  const driver = { ...base, save: () => (end = base.save() as string) };
  const from = SOAK ? undefined : parseReplay(text).from;
  if (!from) {
    const result = await runReplay(driver, text, run);
    if (result.ok && result.roundTrip === 'identical' && end) keepEnd(file, seed, null, end);
    return result;
  }
  const start = await johtoEnd(from.file, seed);
  const loaded = anchoredDriver(driver, start);
  // The loaded map fades in: the replay goes on where the one before it stood idle.
  const reset = async (s: number) => {
    await loaded.reset(s);
    for (let i = 0; i < 300 && !game.canSave(); i++) game.tick();
  };
  const lines = text.split('\n');
  lines[from.line - 1] = `# from ${from.file}: its end is loaded`;
  const result = await runReplay({ ...loaded, reset }, lines.join('\n'), run);
  if (result.ok && result.roundTrip === 'identical' && end) keepEnd(file, seed, start, end);
  return result;
}

/** The engine and the expansion that played an end: the same ones from the same start must reach the same save. */
let playedByKey: string | undefined;
const playedBy = (): string => (playedByKey ??= createHash('sha1').update(engineKey()).update(JSON.stringify(johtoPack())).digest('hex'));

/** A replay's end in the story anchors' folder, by the texts of its chain, the HeartGold import and the seed. */
function endPath(file: string, seed: number): string {
  const hash = createHash('sha1').update(hgssImport());
  for (let at: string | undefined = file; at; at = parseReplay(readJohtoReplay(at)).from?.file) hash.update(at).update(readJohtoReplay(at));
  return join(anchorDir(romCacheDir()), `johto-${file.replace('.replay', '')}-s${seed}-${hash.digest('hex').slice(0, 16)}.json`);
}

/** The kept end, if this game takes it as its own (its save schema and pack versions). */
function keptEnd(file: string, seed: number): Anchor | null {
  const path = endPath(file, seed);
  if (!existsSync(path)) return null;
  const anchor = readAnchor(path);
  const { state } = JSON.parse(anchor.save) as { state: GameState };
  const versions = (packs: { id: string; version: string }[]) => packs.map((p) => `${p.id}@${p.version}`).sort().join();
  const own = state.schemaVersion === SAVE_SCHEMA_VERSION && versions(state.packs) === versions(Object.values(johtoPacks()).map((p) => p.manifest));
  // The soak's games start only from what this engine played.
  return own && (!SOAK || anchor.engine === playedBy()) ? anchor : null;
}

function keepEnd(file: string, seed: number, from: string | null, save: string): void {
  const start = from === null ? null : saveHash(from);
  const kept = keptEnd(file, seed);
  if (kept?.engine === playedBy() && kept.start === start) {
    if (kept.save !== save) expect((JSON.parse(save) as { state: GameState }).state, `${file} seed ${seed}: the same engine from the same start ended in another state`).toEqual((JSON.parse(kept.save) as { state: GameState }).state);
    return;
  }
  writeAnchor(endPath(file, seed), { engine: playedBy(), start, save });
}

/** The save a Johto replay ends with: the kept one, or played now. */
async function johtoEnd(file: string, seed: number): Promise<string> {
  const kept = keptEnd(file, seed);
  if (kept) return kept.save;
  const result = await playChained(johtoGame(seed), file, seed);
  if (result.error) throw new Error(`${file}: ${result.error}`);
  return keptEnd(file, seed)!.save;
}

/** A game at the end of a Johto replay on seed 1. */
export async function playedEnd(file: string): Promise<Game> {
  const game = johtoGame(1);
  game.load(JSON.parse(await johtoEnd(file, 1)) as ReturnType<Game['save']>);
  return game;
}

/** The saves `playedTo` reached, by text: several tests go on from the same place. */
const reached = new Map<string, string>();

/** The game after some lines of a Johto replay (or any replay text). */
export async function playedTo(text: string): Promise<Game> {
  const game = johtoGame(1);
  const known = reached.get(text);
  if (known) {
    game.load(JSON.parse(known) as ReturnType<Game['save']>);
    return game;
  }
  const result = await runReplay(gameDriver(game), text, { registries: game.registries, seed: 1, resolve: resolveJohtoReplay });
  if (result.error) throw new Error(result.error);
  if (game.canSave()) reached.set(text, JSON.stringify(game.save()));
  return game;
}

/** A new session that loads `save` (`arrival`: its place was moved, so its zone is set up anew) and plays on by a replay's timed lines. */
export async function playedFrom(save: ReturnType<Game['save']>, text: string, how?: 'arrival'): Promise<{ game: Game; change: ReturnType<Game['load']> }> {
  const game = johtoGame(1);
  const base = gameDriver(game);
  let change: ReturnType<Game['load']> | undefined;
  const driver = { ...base, reset: (seed: number) => (game.reset(seed), void (change = game.load(structuredClone(save), how))) };
  const result = await runReplay(driver, `+0 wild flee\n${text}`, { registries: game.registries, seed: 1 });
  if (result.error) throw new Error(result.error);
  return { game, change: change! };
}

/** The save, once the field is idle. A scene the arrival starts (a zone's frame script) is pressed through, out of its menus. */
export function savedGame(game: Game) {
  let held: 'a' | 'b' = 'a';
  for (let i = 0; i < 3000 && !game.canSave(); i++) {
    if (i % 8 === 0) game.press((held = game.app() || game.scripts.view().menu ? 'b' : 'a'));
    if (i % 8 === 1) game.release(held);
    game.tick();
  }
  return game.save();
}

/** The button that gets out of the app that is open, at tick `beat`: B. The words' screen then asks whether to stop; the naming screen ends with START, then A on its OK. */
function leaving(app: NonNullable<ReturnType<Game['app']>>, beat: number): 'a' | 'b' | 'start' {
  if (app.app === 'easy-chat') return app.yesNo ? 'a' : 'b';
  if (app.app === 'naming') return beat % 16 ? 'a' : 'start';
  return 'b';
}

/**
 * Plays what runs until the field rests: A on messages, B out of apps, and `answers` to the menus and YES/NOs that come: a
 * list of entries in turn, or what gives the entry for a menu (B for none). What was asked (how many entries each had),
 * what was said, and whether it ended.
 */
export function playAnswers(game: Game, answers: readonly number[] | ((menu: string, entries: number) => number | undefined), ticks = 6000): { asked: number[]; said: string[]; ended: boolean } {
  const asked: number[] = [];
  const said: string[] = [];
  let held: Parameters<Game['press']>[0] = 'a';
  let open = '';
  let answer: number | undefined;
  let down = 0;
  let idle = 0;
  for (let t = 0, beat = 0; t < ticks; t++, beat++) {
    // A frame script starts a tick after the script before it.
    idle = game.canSave() ? idle + 1 : 0;
    if (idle > 0) {
      game.release(held);
      if (idle > 10) return { asked, said, ended: true };
      game.tick();
      continue;
    }
    const { menu, yesNo, message } = game.scripts.view();
    if (message && message.text !== said.at(-1)) said.push(message.text);
    const now = menu ? `${menu.entries.join('|')}\n${message?.text}` : yesNo ? `yes/no\n${message?.text}` : '';
    if (now !== open) {
      open = now;
      down = 0;
      // A menu hears nothing in its first ticks.
      beat = -4;
      game.release(held);
      if (now) {
        const entries = menu ? menu.entries.length : 2;
        answer = typeof answers === 'function' ? answers(now, entries) : answers[asked.length];
        asked.push(entries);
      }
    }
    if (beat >= 0 && beat % 8 === 0) {
      const app = game.app();
      held = app ? leaving(app, beat) : open && answer === undefined ? 'b' : open && down++ < answer! ? 'down' : 'a';
      game.press(held);
    }
    if (beat % 8 === 1) game.release(held);
    game.tick();
  }
  return { asked, said, ended: false };
}

/** Starts every person's and sign's script in the zones from the game's state: how many ran, and which threw or stuck. */
export function talkSweep(game: Game, zones: RegExp, skip: readonly string[] = []): { talked: number; stuck: string[] } {
  const save = savedGame(game);
  const stuck: string[] = [];
  let talked = 0;
  for (const zone of game.registries.zones.values()) {
    if (!zones.test(zone.id)) continue;
    const state = structuredClone(save.state);
    const spawn = spawnPoint(zone, game.registries.matrices.get(zone.matrix)!, game.registries);
    state.player = { zone: zone.id, x: spawn.x, z: spawn.z, y: 0, facing: 'down' };
    game.load({ ...save, state }, 'arrival');
    try {
      savedGame(game);
    } catch (e) {
      stuck.push(`${zone.id} on arrival: ${(e as Error).message} (${game.scripts.view().message?.text ?? 'no message'})`);
      continue;
    }
    const shown = new Set(game.state.objects.filter((o) => o.zone === zone.id).map((o) => o.localId));
    const starts = [
      ...zone.events.objects.filter((o) => o.label && !o.trainer && shown.has(o.localId)).map((o) => ({ label: o.label!, lastTalked: o.localId, source: 'object' as const })),
      ...zone.events.bgs.filter((b) => b.kind !== 'hidden-item').map((b) => ({ label: b.label, source: 'bg' as const })),
    ];
    for (const s of starts.filter((x) => !skip.includes(x.label))) {
      const at = savedGame(game);
      try {
        game.scripts.start({ ...s, zone: zone.id });
        let t = 0;
        let held: Parameters<Game['press']>[0] = 'a';
        for (; t < 6000 && (game.scripts.running() || game.app() || game.inBattle()); t++) {
          // A on messages, B out of menus and apps (a mart's BUY would loop): every scene ends.
          const app = game.app();
          if (t % 8 === 0) game.press((held = app ? leaving(app, t) : game.scripts.view().menu ? 'b' : 'a'));
          if (t % 8 === 1) game.release(held);
          game.tick();
        }
        if (t >= 6000) stuck.push(`${zone.id} ${s.label}: ${JSON.stringify({ message: game.scripts.view().message?.text, menu: !!game.scripts.view().menu, app: game.app()?.app, battle: game.inBattle() })}`);
        talked++;
      } catch (e) {
        stuck.push(`${zone.id} ${s.label}: ${(e as Error).message}`);
      }
      game.load(at);
    }
  }
  return { talked, stuck };
}

type Save = ReturnType<Game['save']>;
/** The save with its player moved. */
export const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};

/** A replay's timed lines (not its setup) from one of its comments (or its start) up to another (or its end). */
export function part(file: string, from?: string, to?: string): string {
  const lines = readJohtoReplay(file).split('\n').filter((l) => !/^(from|set|party|warp) /.test(l));
  const find = (mark: string) => {
    const i = lines.findIndex((l) => l.startsWith(`# ${mark}`));
    if (i < 0) throw new Error(`${file} has no "# ${mark}"`);
    return i;
  };
  return lines.slice(from ? find(from) : 0, to ? find(to) : undefined).join('\n');
}

/** Those lines up to their (first) battle. */
export const upToBattle = (lines: string) => lines.slice(0, lines.indexOf('battle auto')).replace(/advance text \d+\n$/, 'advance text 6000\n');
