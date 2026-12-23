/** What the Johto ROM tests share (tests/integration/johto-*.rom.test.ts): a game with Johto, its replays, a talk sweep. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createBattle } from '@opensinnoh/battle';
import type { AudioCommand } from '@opensinnoh/contracts';
import type { Id, PackData, ReplayLine } from '@opensinnoh/core';
import { CountingStubLog, createGame, gameDriver, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { spawnPoint } from '../packages/cli/src/sweep.ts';
import { johtoPack, johtoSlice } from './johto-rom.ts';
import { runReplay } from './replay.ts';
import { romSlice } from './rom.ts';

const dir = join(import.meta.dirname, 'johto-replays');
export const readJohtoReplay = (file: string): string => readFileSync(join(dir, file), 'utf8');
export const resolveJohtoReplay = (file: string) => ({ name: file, text: readJohtoReplay(file) });

let packs: { platinum: PackData; hgss: PackData; johto: PackData } | undefined;
/** Platinum's slice, the add-on's and the expansion, loaded once per test file. */
export const johtoPacks = () => (packs ??= { platinum: romSlice().pack, hgss: johtoSlice(), johto: johtoPack() });

export function johtoGame(seed: number, use: PackData[] = Object.values(johtoPacks()), audio?: { send(c: AudioCommand): void }): Game {
  return createGame({ packs: use, createWorld, createScriptRunner, createBattle, createApp, seed, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z', ...(audio ? { audio } : {}) });
}

/** The saves `playJohto` and `playedTo` reached, by text: several tests go on from the same place. */
const reached = new Map<string, string>();

/** Plays a replay; the battles' enemy levels and the music started while each is up, by battle. */
export async function playJohto(file: string, seed: number) {
  const started: Id[] = [];
  const game = johtoGame(seed, undefined, { send: (c) => void (c.op === 'start' && started.push(c.seq)) });
  const battles: { levels: number[]; species: Id[]; music: Id[] }[] = [];
  let open: (typeof battles)[number] | null = null;
  const beforeLine = (_line: ReplayLine) => {
    const b = game.snapshot().battle;
    if (!b) return void (open = null);
    if (!open) battles.push((open = { levels: [], species: [], music: [...started.slice(-3)] }));
    for (const x of b.battlers) {
      if (x.side !== 'enemy' || open.species.includes(x.species)) continue;
      open.levels.push(x.level);
      open.species.push(x.species);
    }
  };
  const result = await runReplay(gameDriver(game), readJohtoReplay(file), { registries: game.registries, seed, name: file, beforeLine, resolve: resolveJohtoReplay });
  if (seed === 1 && result.ok && game.canSave()) reached.set(readJohtoReplay(file), JSON.stringify(game.save()));
  return { game, result, battles, started };
}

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

/** The save, once the field is idle. A scene the arrival starts (a zone's frame script) is pressed through. */
export function savedGame(game: Game) {
  for (let i = 0; i < 3000 && !game.canSave(); i++) {
    if (i % 8 === 0) game.press(game.app() ? 'b' : 'a');
    if (i % 8 === 1) game.release(game.app() ? 'b' : 'a');
    game.tick();
  }
  return game.save();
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
        let held: 'a' | 'b' = 'a';
        for (; t < 6000 && (game.scripts.running() || game.app() || game.inBattle()); t++) {
          // A on messages, B out of menus and apps (a mart's BUY would loop): every scene ends.
          if (t % 8 === 0) game.press((held = game.app() || game.scripts.view().menu ? 'b' : 'a'));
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
