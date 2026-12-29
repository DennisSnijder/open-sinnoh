/**
 * The careless player let loose in the middle of a replay: the replay plays the way to a moment (its setup, the script that
 * opens a contest, a battle, a board), stops before one of its lines, and random play goes on from there.
 */
import { describe, expect, it } from 'vitest';
import { Prng, recalc, type Id } from '@opensinnoh/core';
import { DEVICE_OPTION_COUNTS, dexOf, giveItem, POKETCH_APPS, poketchAppId, registerPoketchApp, setupPokemon, type DeviceOptions, type GameState, type Registries } from '@opensinnoh/contracts';
import { createBattle, createContestMoveAnimation } from '@opensinnoh/battle';
import { CountingStubLog, createGame, gameDriver, memoryDevice, runReplay, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { ROM, romPacks, romSlice } from '../rom.ts';
import { SOAK } from '../soak.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';
import { readReplay } from './anchor-key.ts';
import { CarelessPlayer } from './careless-player.ts';

/** Not for longer: the replays set up a moment, not the story before it, and its scripts a map away then fail as they should. */
const TICKS = 8000;
const RUNS = Array.from({ length: SOAK ? 40 : 1 }, (_, i) => i + 1);

const P = (name: string) => `platinum:${name}` as Id;
/** Each a level away from a new move or an evolution, or an egg about to hatch; the last ones hold what works on its own in battle. */
const TEAM: [species: string, level: number, item?: string][] = [
  ['MONFERNO', 35], ['STARAVIA', 33], ['EEVEE', 28, 'LEFTOVERS'], ['LUXIO', 29], ['HAUNTER', 38, 'FOCUS_SASH'], ['NINCADA', 19], ['MAGIKARP', 19], ['GABITE', 47, 'SITRUS_BERRY'],
  ['KIRLIA', 29], ['WURMPLE', 6], ['CHINGLING', 18, 'SOOTHE_BELL'], ['DITTO', 30, 'QUICK_POWDER'], ['BUDEW', 20], ['MIME_JR', 17], ['SMEARGLE', 25], ['CHANSEY', 30, 'LUCKY_PUNCH'],
];

/** What a player may have by then: a full party (some weak, ill, with little PP), every item, the whole Pokétch. */
function richer(state: GameState, registries: Registries, rng: Prng): void {
  const dex = dexOf(registries);
  while (state.party.length < 6) {
    const slot = state.party.length;
    const [species, level, item] = TEAM[rng.below(TEAM.length)]!;
    const mon = setupPokemon(state, registries, slot, P(`SPECIES_${species}`), level);
    mon.exp = dex.expTable(dex.form(mon.species, mon.form).growthRate)[level + 1]! - 1;
    mon.heldItem = item ? P(`ITEM_${item}`) : null;
    if (rng.below(4) === 0) mon.friendship = 255;
    recalc(dex, mon);
    if (slot > 1 && rng.below(5) === 0) Object.assign(mon, { isEgg: true, friendship: 0, heldItem: null });
    state.party.push(mon);
  }
  const alone = rng.below(4) === 0;
  for (const [i, mon] of state.party.entries()) {
    if (mon.isEgg) continue;
    if (i > 0 && (alone || rng.below(6) === 0)) mon.hp = 0;
    else if (rng.below(3) === 0) mon.hp = 1;
    if (mon.hp && rng.below(4) === 0) mon.status = (['sleep', 'poison', 'burn', 'freeze', 'paralysis', 'toxic'] as const)[rng.below(6)]!;
    if (rng.below(4) === 0) mon.pp = mon.pp.map((pp) => Math.min(pp, rng.below(2)));
  }
  for (const id of registries.items.keys()) giveItem(state, registries, id, 1 + rng.below(5));
  state.money = 500_000;
  state.registeredItem = P(['ITEM_BICYCLE', 'ITEM_OLD_ROD', 'ITEM_SUPER_ROD', 'ITEM_VS_SEEKER', 'ITEM_POKE_RADAR'][rng.below(5)]!);
  state.registeredWheel = [P('ITEM_BICYCLE'), P('ITEM_OLD_ROD')];
  if (state.poketch.enabled) for (const app of POKETCH_APPS) registerPoketchApp(state.poketch, poketchAppId('platinum', app), registries.poketchApps);
}

/** The game stopped before line `at` of a replay that sets itself up from nothing. */
export async function sceneGame(file: string, at: number, seed: number): Promise<Game> {
  const device = memoryDevice();
  const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createContestAnimation: createContestMoveAnimation, createApp, createPoketch, device, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' });
  await game.loadBattleEngine();
  const stop = `stopped at line ${at}`;
  const beforeLine = (l: { line: number }) => {
    if (l.line >= at) throw new Error(stop);
  };
  const result = await runReplay(gameDriver(game), readReplay(file), { registries: game.registries, seed: 1, name: file, repeat: false, resolve: resolveReplay, beforeLine });
  if (result.error !== stop) throw new Error(`${file}, before line ${at}: ${result.error ?? 'the replay ended'}`);
  game.wildBattles = 'battle';
  game.evolutions = 'manual';
  const rng = new Prng(seed);
  // Every other seed with what a late player has; a team always, as the battles met on the way need one.
  if ((seed % 2 || !game.state.party.length) && game.canSave()) {
    const save = game.save();
    richer(save.state, game.registries, rng);
    game.load(save);
  }
  if (seed % 4 > 1) for (const [key, n] of Object.entries(DEVICE_OPTION_COUNTS)) if (key !== 'buttonMode' && key !== 'textSpeed') device.setOption(key as keyof DeviceOptions, rng.below(n));
  game.textSpeed = 2;
  // The replay's last line may have answered a question already.
  game.tick();
  return game;
}

/** [replay, the line to stop before, the screen open there: an app, `battle` or `field`]. */
export type Scene = readonly [file: string, line: number, at: string];

/** Random play from each scene: nothing throws, nothing gets stuck, and every save made on the way loads as it was. */
export function randomScenes(name: string, scenes: readonly Scene[]): void {
  describe.skipIf(!ROM)(`random presses ${name} (OPENSINNOH_NDS_ROM)`, () => {
    for (const [file, line, at] of scenes)
      it.each(RUNS)(`${file} from line ${line}, seed %i`, async (seed) => {
        const game = await sceneGame(file, line, seed);
        expect(game.app()?.app ?? (game.inBattle() ? 'battle' : 'field')).toBe(at);
        new CarelessPlayer(game, seed).play(TICKS);
      }, 600_000);
  });
}
