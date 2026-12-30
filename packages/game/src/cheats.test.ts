/** `GameState.cheats` in the save, and what a battle is started with while cheats are on. A fake battle records it. */
import { describe, expect, it } from 'vitest';
import type { BattleDeps, BattleSetup, BattleView, Cheats, CreateBattle, CreateWorld, WildSpec } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';
import { createGame } from './game.ts';
import { saveToJson } from './index.ts';
import { CountingStubLog } from './stub-log.ts';

const id = (s: string) => `fixture:${s}` as Id;
const ALL: Cheats = { on: true, since: '2009-03-22', walls: true, noWild: true, catch: true, shiny: true, exp: 4 };

function game() {
  const started: { setup: BattleSetup; deps: BattleDeps }[] = [];
  let start!: (s: BattleSetup) => void;
  const createWorld: CreateWorld = (deps) => {
    start = deps.battles.start;
    return createFakeWorld(deps);
  };
  const createBattle: CreateBattle = (setup, deps) => {
    started.push({ setup, deps });
    return {
      step: () => {}, choose: () => {}, view: () => ({ battlers: [] }) as unknown as BattleView, prompting: () => false, waitsForButton: () => false, onScreen: () => [], ending: () => null, app: () => null, appDone: () => {},
      done: () => ({ outcome: 'won', turns: 1, ballsThrown: 0, defeated: 0, party: deps.party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled: [] }),
    };
  };
  const g = createGame({ packs: [readPack('fixture')], createWorld, createScriptRunner: createFakeScriptRunner, createBattle, seed: 1, log: new CountingStubLog(() => {}), now: () => 'now' });
  const fight = (cheats: Cheats | undefined, setup: Partial<BattleSetup>) => {
    if (cheats) g.state.cheats = { ...cheats };
    else delete g.state.cheats;
    start({ kind: 'wild', trainers: [], wild: [{ species: id('SPECIES_SKYLET'), level: 3 }], background: null, terrain: null, time: 'day', ...setup } as BattleSetup);
    for (let i = 0; i < 10 && g.inBattle(); i++) g.tick();
    return started.at(-1)!;
  };
  return { g, fight };
}

describe('the battles', () => {
  const roamer = { species: id('SPECIES_SKYLET'), level: 50, roamer: { hp: 9, status: 'none' } } as unknown as WildSpec;
  it('without cheats, or with them off, have nothing of them', () => {
    const { fight } = game();
    for (const c of [undefined, { ...ALL, on: false }]) {
      const { setup, deps } = fight(c, {});
      expect(setup.wild).toEqual([{ species: id('SPECIES_SKYLET'), level: 3 }]);
      expect('cheats' in deps).toBe(false);
    }
  });
  it('wild Pokémon are shiny, both of two; not a roamer, whose values are in the save, and not the one of the catching lesson', () => {
    const { fight } = game();
    const two = [{ species: id('SPECIES_SKYLET'), level: 3 }, { species: id('SPECIES_MOSSLET'), level: 4 }];
    expect(fight(ALL, { wild: two }).setup.wild.map((w) => w.shiny)).toEqual([true, true]);
    expect(fight({ ...ALL, shiny: undefined } as Cheats, { wild: two }).setup.wild.map((w) => w.shiny)).toEqual([undefined, undefined]);
    expect(fight(ALL, { wild: [roamer] }).setup.wild).toEqual([roamer]);
    expect(fight(ALL, { kind: 'tutorial' }).setup.wild[0]!.shiny).toBeUndefined();
    expect(fight(ALL, { kind: 'trainer', trainers: [id('TRAINER_CAMPER')], wild: [] }).setup).toMatchObject({ kind: 'trainer', wild: [] });
  });
  it('the Battle Frontier\'s are as its rules have them', () => {
    const { g, fight } = game();
    expect(fight(ALL, {}).deps.cheats).toMatchObject({ catch: true, exp: 4 });
    const frontier = { trainers: [{ class: id('TRAINER_CLASS_CAMPER') }] } as BattleSetup['frontier'];
    expect('cheats' in fight(ALL, { kind: 'trainer', trainers: [id('TRAINER_CAMPER')], wild: [], frontier }).deps).toBe(false);
    const factory = 'platinum:MAP_HEADER_BATTLE_FACTORY' as Id;
    (g.registries.zones as Map<Id, unknown>).set(factory, { ...g.registries.zones.get(g.state.player.zone)!, id: factory });
    g.state.player.zone = factory;
    const inside = fight(ALL, {});
    expect(['cheats' in inside.deps, inside.setup.wild[0]!.shiny]).toEqual([false, undefined]);
  });
});

describe('the save', () => {
  it('has no field until the player turns cheats on, and keeps the choices then', () => {
    const { g } = game();
    expect('cheats' in g.state).toBe(false);
    const plain = saveToJson(g.save());
    expect(plain).not.toContain('cheats');
    // The version is the one a save without them has: an older game reads it as before.
    g.state.cheats = { ...ALL };
    const env = JSON.parse(saveToJson(g.save())) as ReturnType<typeof g.save>;
    expect(env.state.schemaVersion).toBe((JSON.parse(plain) as typeof env).state.schemaVersion);
    const again = game().g;
    again.load(env);
    expect(again.state.cheats).toEqual(ALL);
    again.load(JSON.parse(plain) as typeof env);
    expect('cheats' in again.state).toBe(false);
  });
  it('refuses what is no choice of the page', () => {
    const { g } = game();
    for (const [bad, where] of [[{ ...ALL, exp: 3 }, 'exp'], [{ ...ALL, walls: false }, 'walls'], [{ on: true }, 'since'], [{ ...ALL, fly: true }, 'fly']] as const) {
      g.state.cheats = { ...ALL };
      const env = JSON.parse(saveToJson(g.save())) as ReturnType<typeof g.save>;
      env.state.cheats = bad as unknown as Cheats;
      expect(() => game().g.load(env), where).toThrow(where);
    }
  });
});
