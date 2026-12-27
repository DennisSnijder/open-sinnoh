/**
 * Mods' scripts that run by themselves at a step, a catch and a battle's end (`moments` records, contracts 0.95.0), end to
 * end on the fixture with the real world, script runner and menus. The battles are the real engine's where the test is
 * about one (a catch, a trainer), else a stand-in that ends as told.
 */
import { describe, expect, it } from 'vitest';
import type { Button, Id, PackData } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { setupPokemon, type BattleResult, type BattleSetup, type BattleView, type CreateBattle, type CreateWorld, type GameState } from '@opensinnoh/contracts';
import { createGame, gameDriver, runReplay, saveToJson, type Game } from '@opensinnoh/game';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { readPack } from '../../packages/game/test/packs.ts';
import { CATCH_CLUB, CLUB, momentMod, says, type MomentMod } from '../fixtures/moment-mod.ts';

const f = (name: string) => `fixture:${name}` as Id;
const SAVED = '1970-01-01T00:00:00.000Z';

/** Battles that end after two ticks, each with the next of `results` (the party as it went in unless told). */
const fakeBattles = (results: (Partial<BattleResult> & Pick<BattleResult, 'outcome'>)[]): CreateBattle => (_setup, deps) => {
  let ticks = 0;
  const result = results.shift()!;
  return {
    step: () => void ticks++,
    choose: () => {},
    view: () => ({ battlers: [] }) as unknown as BattleView,
    prompting: () => false,
    waitsForButton: () => false,
    onScreen: () => [],
    done: () => (ticks >= 2 ? { turns: 1, ballsThrown: 0, defeated: 0, party: deps.party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled: [], ...result } : null),
    ending: () => null,
    app: () => null,
    appDone: () => {},
  };
};

interface Field extends Game {
  /** Starts a battle as the world does. */
  meet(setup?: Partial<BattleSetup>): void;
}

/** On the idle field at a place (the western route's grass, away from it by default). */
function field(mods: PackData[], { battle = createBattle, at = ['ROUTE_W', 20, 20], edit = () => {} }: { battle?: CreateBattle; at?: [string, number, number]; edit?: (s: GameState) => void } = {}): Field {
  let start!: (s: BattleSetup) => void;
  const world: CreateWorld = (deps) => {
    start = deps.battles.start;
    return createWorld(deps);
  };
  const g = createGame({ packs: [readPack('fixture'), ...mods], createWorld: world, createScriptRunner, createBattle: battle, createApp, seed: 1, now: () => SAVED });
  settle(g);
  const s = g.save();
  s.state.party.push(setupPokemon(s.state, g.registries, 0, f('SPECIES_SKYLET'), 20));
  Object.assign(s.state.player, { zone: f(at[0]), x: at[1], z: at[2], facing: 'left' });
  s.state.objects = [];
  edit(s.state);
  g.load(s, 'arrival');
  settle(g);
  return Object.assign(g, { meet: (setup: Partial<BattleSetup> = {}) => start({ kind: 'wild', trainers: [], wild: [{ species: f('SPECIES_BURROWBIT'), level: 3 }], background: null, terrain: null, time: 'day', ...setup } as BattleSetup) });
}

const press = (g: Game, b: Button) => {
  g.press(b);
  g.advance(2);
  g.release(b);
  g.advance(2);
};
/** Presses A until the field is idle; the lines read on the way, each once. */
function settle(g: Game, max = 900): string[] {
  const read: string[] = [];
  for (let i = 0; i < max && !g.canSave(); i++) {
    const m = g.scripts.view().message;
    if (m?.waitingForInput) read.push(m.text);
    press(g, 'a');
  }
  expect(g.canSave()).toBe(true);
  return read;
}
const variable = (g: Game, id: string) => g.state.vars[id as Id] ?? 0;
/** Steps one tile. */
function walk(g: Game, dir: 'left' | 'right', steps = 1): void {
  for (let i = 0; i < steps; i++) {
    const { x } = g.state.player;
    g.press(dir);
    for (let t = 0; t < 30 && g.state.player.x === x; t++) g.advance(1);
    g.release(dir);
    expect(g.state.player.x).not.toBe(x);
    for (let t = 0; t < 30 && !g.world.idle(); t++) g.advance(1);
    g.advance(1);
  }
}

const club = () => momentMod(CATCH_CLUB);
const caught = (g: Game, box: number | null): BattleResult['caught'] => ({ mon: setupPokemon(g.state, g.registries, 1, f('SPECIES_BURROWBIT'), 3), box });
/** A mod that counts and says one line at a moment. */
const line = (id: string, on: 'step' | 'caught' | 'battle-end', text: string, extra: Partial<MomentMod> = {}) =>
  momentMod({ id, moments: [[on, 'Say', on === 'step' ? ['VAR_ON', 1] : undefined]], vars: ['VAR_ON'], texts: { Text: text }, ir: says('Say', 'Text'), ...extra });

describe('a Pokémon was caught, a battle ended', () => {
  it('a counter speaks at the third catch, with what was caught and where it went; the prize only for a win', async () => {
    const g = createGame({ packs: [readPack('fixture'), club()], createWorld, createScriptRunner, createBattle, createApp, seed: 1, now: () => SAVED });
    const hunt = (n: number) => `until wild fixture:SPECIES_BURROWBIT left right 9000\nbattle catch fixture:ITEM_CAPTURE_ORB 9000\n${n === 3 ? `until message\n+0 assert text ${CLUB}:Text_Third 0\nadvance text 600\n` : ''}until idle\n+0 assert var ${CLUB}:VAR_CAUGHT ${n}\n+0 assert var ${CLUB}:VAR_SPECIES 5\n+0 assert var ${CLUB}:VAR_WHERE 0\n+0 assert var ${CLUB}:VAR_RESULT 4\n+0 assert var ${CLUB}:VAR_FOE 5\n`;
    const replay = `warp fixture:ROUTE_W 6 6 left\nparty 0 fixture:SPECIES_SKYLET 5\ngive item fixture:ITEM_CAPTURE_ORB 60\nuntil idle\n${[1, 2, 3].map(hunt).join('+0 reload\nuntil idle\n')}`;
    const r = await runReplay(gameDriver(g), replay, { registries: g.registries, seed: 1, name: 'club.replay' });
    expect(r.error).toBeUndefined();
    expect(r).toMatchObject({ ok: true, determinism: 'identical' });
  });

  it('a trainer: the battle’s own script to its end first, then the prize; the trainer’s number, no wild species', () => {
    const g = field([club(), line('last-word', 'battle-end', 'Well fought.')], { at: ['ROUTE_E', 42, 15] });
    const { money } = g.state;
    g.press('up');
    g.advance(20);
    g.release('up');
    const read: string[] = [];
    for (let i = 0; i < 9000 && !(g.battles.length && g.canSave()); i++) {
      const p = g.battle?.view().prompt;
      if (p?.kind === 'command') g.battleChoose({ kind: 'move', slot: 0 });
      else if (p?.kind === 'learn') g.battleChoose({ kind: 'keep' });
      const m = g.scripts.view().message;
      if (!g.battle && m?.waitingForInput) read.push(m.text);
      press(g, 'a');
    }
    expect(g.battles.map((b) => b.result)).toEqual(['won']);
    expect(read.at(-1)).toBe('Well fought.');
    expect(g.state.flags[f('FLAG_TRAINER_HIKER')]).toBe(true);
    const trainer = g.registries.trainers.get(f('TRAINER_HIKER'))!.sourceIndex!;
    expect(['VAR_RESULT', 'VAR_FOE', 'VAR_TRAINER'].map((v) => variable(g, `${CLUB}:${v}`))).toEqual([1, 0, trainer]);
    expect(g.state.money).toBeGreaterThan(money + 100);
  });

  it('a full party: the box it went to; the catch comes before the end of its battle', () => {
    const result: Partial<BattleResult> & { outcome: 'caught' } = { outcome: 'caught' };
    const order = [line('one', 'battle-end', 'It is over.'), line('two', 'caught', 'Got it.')];
    const g = field([club(), ...order], { battle: fakeBattles([result]) });
    result.caught = caught(g, 1);
    g.meet();
    g.advance(4);
    expect(settle(g)).toEqual(['Got it.', 'It is over.']);
    expect(['VAR_CAUGHT', 'VAR_SPECIES', 'VAR_WHERE', 'VAR_RESULT'].map((v) => variable(g, `${CLUB}:${v}`))).toEqual([1, 5, 2, 4]);
  });

  it('two mods at one moment both run, in load order; meanwhile the player is held and nothing is saved', () => {
    const g = field([line('bbb', 'battle-end', 'First.'), line('aaa', 'battle-end', 'Second.')], { battle: fakeBattles([{ outcome: 'won' }]) });
    g.meet();
    g.press('right');
    const { x } = g.state.player;
    let blocked = 0;
    for (let i = 0; i < 30 && !g.scripts.running(); i++) {
      if (!g.inBattle() && !g.canSave()) {
        blocked++;
        expect(() => g.save()).toThrow("a mod's script is about to start");
      }
      g.advance(1);
    }
    g.release('right');
    expect(blocked).toBeGreaterThan(0);
    expect(settle(g)).toEqual(['First.', 'Second.']);
    expect(g.state.player.x).toBe(x);
  });

  it('when holds back what it does not match, read as the moment happens', () => {
    // The first record's script makes the second's condition true: too late for this battle, in time for the next.
    const mod = momentMod({ id: 'two-step', moments: [['battle-end', 'Arm'], ['battle-end', 'Say', ['VAR_ON', 1]]], vars: ['VAR_ON'], texts: { Text: 'Now.' }, ir: `~:Arm::\n  set_var_from_value var(~:VAR_ON), 1\n  end\n\n${says('Say', 'Text')}` });
    const g = field([mod], { battle: fakeBattles([{ outcome: 'won' }, { outcome: 'fled' }]) });
    g.meet();
    g.advance(4);
    expect(settle(g)).toEqual([]);
    g.meet();
    g.advance(4);
    expect(settle(g)).toEqual(['Now.']);
  });

  it('evolutions come before it', () => {
    const g = field([line('last-word', 'battle-end', 'All done.')], { battle: fakeBattles([{ outcome: 'won', levelled: [0] }]), edit: (s) => void (s.party[0]!.species = f('SPECIES_MOSSLET')) });
    g.meet();
    let evolved = false;
    for (let i = 0; i < 900 && !g.scripts.running(); i++) {
      if (g.app()?.app === 'evolution') evolved = true;
      press(g, i % 2 ? 'a' : 'up');
    }
    expect([evolved, g.app(), g.state.party[0]!.species]).toEqual([true, null, 'fixture:SPECIES_MOSSGROVE']);
    expect(settle(g)).toEqual(['All done.']);
  });

  it('a blackout drops it; the next battle brings it again', () => {
    const g = field([line('last-word', 'battle-end', 'All done.')], { battle: fakeBattles([{ outcome: 'lost' }, { outcome: 'enemy-fled' }]) });
    g.meet();
    g.advance(4);
    const read = settle(g);
    expect(g.state.player.zone).toBe('fixture:ROOM');
    expect(read[0]).toBe(g.registries.texts.get(f('Text_BlackOutRecover'))!.text);
    expect(read).not.toContain('All done.');
    g.meet();
    g.advance(4);
    expect(settle(g)).toEqual(['All done.']);
  });

  it('after a battle on a bike slope it waits until the player has rolled off', () => {
    const g = field([line('last-word', 'battle-end', 'All done.')], { at: ['TERRAIN', 26, 12], battle: fakeBattles([{ outcome: 'won' }]), edit: (s) => Object.assign(s, { playerState: 'cycle', cyclingGear: 1 }) });
    g.press('up');
    for (let i = 0; i < 30 && g.state.player.z === 12; i++) g.advance(1);
    g.release('up');
    expect(g.world.idle()).toBe(false);
    g.meet();
    g.advance(4);
    expect(settle(g)).toEqual(['All done.']);
    expect(g.state.player.z).toBe(12);
  });

  it('one may start a battle, which brings no moments, and one may warp', () => {
    const rematch = momentMod({ id: 'rematch', moments: [['battle-end', 'Again']], vars: ['VAR_RUNS'], ir: '~:Again::\n  add_var var(~:VAR_RUNS), 1\n  lock_all\n  start_wild_battle species(fixture:SPECIES_SKYLET), 2\n  release_all\n  end\n' });
    const results = [{ outcome: 'won' as const }, { outcome: 'won' as const }, { outcome: 'won' as const }];
    const g = field([rematch], { battle: fakeBattles(results) });
    g.meet();
    g.advance(4);
    settle(g);
    expect([variable(g, 'rematch:VAR_RUNS'), g.battles.length, results.length]).toEqual([1, 2, 1]);

    const home = momentMod({ id: 'way-home', moments: [['battle-end', 'Home']], ir: '~:Home::\n  lock_all\n  fade_screen 6, 1, 0, 0\n  wait_fade_screen\n  warp map(fixture:SHOP), 0, 16, 18, 0\n  fade_screen 6, 1, 1, 0\n  wait_fade_screen\n  release_all\n  end\n' });
    const h = field([home, line('zz-after', 'battle-end', 'Here already.')], { battle: fakeBattles([{ outcome: 'won' }]) });
    h.meet();
    h.advance(4);
    expect(settle(h)).toEqual(['Here already.']);
    expect(h.state.player.zone).toBe('fixture:SHOP');
  });

  it('the catching lesson is not the player’s battle', () => {
    const g = field([line('last-word', 'battle-end', 'All done.')], { battle: fakeBattles([{ outcome: 'caught' }]) });
    g.meet({ kind: 'tutorial' });
    g.advance(4);
    expect(settle(g)).toEqual([]);
  });
});

describe('a step was taken', () => {
  /** Speaks on the next step once VAR_ON is 1, and turns it off. */
  const stepper = (id = 'stepper', text = 'One step.') => line(id, 'step', text, { ir: `~:Say::\n  set_var_from_value var(~:VAR_ON), 0\n  go_to label(~:Line)\n\n${says('Line', 'Text')}` });
  const arm = (g: Game, id = 'stepper') => void (g.state.vars[`${id}:VAR_ON` as Id] = 1);

  it('runs once its when holds: a step does it, a turn in place does not; two mods both run', () => {
    const g = field([stepper(), stepper('other', 'Two steps.')]);
    walk(g, 'left', 3);
    expect(g.canSave()).toBe(true);
    arm(g);
    arm(g, 'other');
    g.press('up');
    g.advance(1);
    g.release('up');
    g.advance(8);
    expect([g.state.player.facing, g.canSave()]).toEqual(['up', true]);
    walk(g, 'left');
    expect(settle(g)).toEqual(['One step.', 'Two steps.']);
    walk(g, 'left', 3);
    expect(g.canSave()).toBe(true);
  });

  it('on the Bicycle and surfing too', () => {
    const bike = field([stepper()], { edit: (s) => void (s.playerState = 'cycle') });
    arm(bike);
    walk(bike, 'left');
    expect(settle(bike)).toEqual(['One step.']);
    const surf = field([stepper()], { at: ['TERRAIN', 6, 5], edit: (s) => void (s.playerState = 'surf') });
    arm(surf);
    walk(surf, 'left');
    expect(settle(surf)).toEqual(['One step.']);
    expect(surf.state.playerState).toBe('surf');
  });

  it("gives way to the game's own script on that step: skipped, not kept for later", () => {
    const g = field([stepper()], { edit: (s) => void (s.repel = 1) });
    arm(g);
    walk(g, 'left');
    expect(settle(g)).toEqual([g.registries.texts.get(f('CommonStrings_Text_RepelsEffectWoreOff'))!.text]);
    expect(g.scripts.running()).toBe(false);
    walk(g, 'left');
    expect(settle(g)).toEqual(['One step.']);
  });
});

describe('without a moment', () => {
  /** A walk through the grass with its wild battles, fought. */
  const walked = (mods: PackData[]) => {
    const g = field(mods, { at: ['ROUTE_W', 6, 6], battle: fakeBattles(Array.from({ length: 50 }, () => ({ outcome: 'won' as const }))) });
    for (let i = 0; i < 1500; i++) {
      if (i % 20 === 0) {
        g.release(i % 40 ? 'left' : 'right');
        g.press(i % 40 ? 'right' : 'left');
      }
      g.advance(1);
    }
    return { tick: g.state.tick, rng: g.state.rng, field: g.state.fieldRng, wild: g.state.encounterRng, player: g.state.player, battles: g.battles };
  };
  it('nothing changes: the same walk, random numbers and battles, with no mod or with one whose when never holds', () => {
    const plain = walked([]);
    expect(plain.battles.length).toBeGreaterThan(1);
    expect(walked([line('never', 'step', 'Never.')])).toEqual(plain);
  });

  it('turning the mod off puts only its vars away', () => {
    const g = field([club()], { battle: fakeBattles([{ outcome: 'won' }]) });
    g.meet();
    g.advance(4);
    settle(g);
    const plain = createGame({ packs: [readPack('fixture')], createWorld, createScriptRunner, createApp, seed: 1, now: () => SAVED });
    expect(plain.load(JSON.parse(saveToJson(g.save())))).toMatchObject({ removed: [`${CLUB}@1.0.0`], dropped: 0 });
    settle(plain);
    expect(plain.state.modsOff).toMatchObject([{ id: CLUB, flags: {} }]);
  });
});
