/**
 * After a battle (decomp BATTLE_STATE_CHECK_EVOLUTION, Battle_FindEvolvingPartyMember): each party member
 * that levelled is checked in slot order and the evolution scene opens for each that evolves, one after
 * the other; nothing after a loss. A fake battle and a fake evolution app (the menus own the scene).
 */
import { describe, expect, it } from 'vitest';
import { setupPokemon, type AppRequest, type BattleKind, type BattleSetup, type BattleView, type CreateApp, type CreateBattle, type CreateScriptRunner, type CreateWorld } from '@opensinnoh/contracts';
import type { Id } from '@opensinnoh/core';
import { createGame } from './game.ts';
import { CountingStubLog } from './stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

const id = (s: string) => `fixture:${s}` as Id;

function setup(outcome: 'won' | 'lost' | 'fled', levelled: number[], kind: BattleKind = 'wild', after?: 'blackout' | 'goes-on') {
  let start!: (s: BattleSetup) => void;
  let blackOut!: () => void;
  /** The battle's own script, while it runs. */
  const script = { running: false };
  const world: CreateWorld = (deps) => {
    ({ start, blackOut } = deps.battles);
    return createFakeWorld(deps);
  };
  const battle: CreateBattle = (_setup, deps) => {
    let ticks = 0;
    const result = { outcome, turns: 1, ballsThrown: 0, defeated: 0, party: deps.party, money: deps.money, bag: deps.bag, caught: null, seen: [], levelled };
    return {
      step: () => void ticks++,
      choose: () => {},
      view: () => ({ battlers: [] }) as unknown as BattleView,
      prompting: () => false,
      waitsForButton: () => false,
      onScreen: () => [],
      // Its exit fades for two ticks.
      ending: () => (ticks >= 2 ? result : null),
      done: () => (ticks >= 4 ? result : null),
      app: () => null,
      appDone: () => {},
    };
  };
  // The battle's own script waits for it; four ticks after it, it calls the blackout and ends, or goes on.
  let scripted = 0;
  const createScriptRunner: CreateScriptRunner = (deps) => ({
    ...createFakeScriptRunner(deps),
    running: () => after === 'goes-on' || (after === 'blackout' && scripted < 4),
    step: () => {
      if (after === 'blackout' && ++scripted === 4) blackOut();
    },
  });
  const opened: AppRequest[] = [];
  const createApp: CreateApp = (request) => {
    opened.push(request);
    // The scene "plays" for three ticks.
    let n = 0;
    return { step: () => (++n >= 3 ? { app: 'evolution', evolved: true } : null), view: () => ({ app: 'evolution' }) as never };
  };
  const scripts: CreateScriptRunner = (deps) => {
    const r = createFakeScriptRunner(deps);
    const running = r.running.bind(r);
    return Object.assign(r, { running: () => script.running || running() });
  };
  const log = new CountingStubLog(() => {});
  const game = createGame({ packs: [readPack('fixture')], createWorld: world, createScriptRunner: after ? createScriptRunner : scripts, createBattle: battle, createApp, seed: 1, log, now: () => '2026-10-14T00:00:00.000Z' });
  const s = game.state;
  // Slot 0: Mosslet at 16 (evolves by level), 1: Burrowbit (a stone only), 2: Mosslet at 15 (not yet), 3: Mosslet at 18.
  s.party = [setupPokemon(s, game.registries, 0, id('SPECIES_MOSSLET'), 16), setupPokemon(s, game.registries, 1, id('SPECIES_BURROWBIT'), 9), setupPokemon(s, game.registries, 2, id('SPECIES_MOSSLET'), 15), setupPokemon(s, game.registries, 3, id('SPECIES_MOSSLET'), 18)];
  start({ kind, trainers: [], wild: [{ species: id('SPECIES_SKYLET'), level: 3 }], background: null, terrain: null, time: 'day', music: id('SEQ_ROUTE') } as BattleSetup);
  return { game, opened, log, script, blackOut: () => blackOut() };
}

describe('evolutions after a battle', () => {
  it('opens the scene for each levelled member that can evolve, in slot order, B allowed and "What?" first', () => {
    const { game, opened } = setup('won', [0, 1, 2, 3]);
    for (let i = 0; i < 30 && (game.inBattle() || game.app()); i++) game.tick();
    expect(opened).toEqual([
      { app: 'evolution', slot: 0, target: id('SPECIES_MOSSGROVE'), method: 'LEVEL', source: 'battle' },
      { app: 'evolution', slot: 3, target: id('SPECIES_MOSSGROVE'), method: 'LEVEL', source: 'battle' },
    ]);
    expect(game.app()).toBeNull();
  });

  it('a flight counts too; a loss evolves nothing', () => {
    const fled = setup('fled', [0]);
    for (let i = 0; i < 10; i++) fled.game.tick();
    expect(fled.opened).toHaveLength(1);
    const lost = setup('lost', [0, 3]);
    for (let i = 0; i < 10; i++) lost.game.tick();
    expect(lost.opened).toEqual([]);
  });

  it('tells from the first tick of the exit what the screen stays black for', () => {
    /** `afterBattle` of each tick, the same ones in a row once. */
    const after = (...args: Parameters<typeof setup>) => {
      const { game } = setup(...args);
      const seen: string[] = [];
      for (let i = 0; i < 40; i++) {
        game.tick();
        const now = `${game.inBattle() ? 'battle' : game.app() ? 'app' : 'field'} ${game.afterBattle()}`;
        if (seen.at(-1) !== now) seen.push(now);
        if (game.blackOutScreen()) return [...seen, 'black'];
      }
      return seen;
    };
    expect(after('won', [0, 1, 2])).toEqual(['battle null', 'battle evolution', 'app evolution', 'field null']);
    expect(after('won', [1, 2])).toEqual(['battle null', 'field null']);
    expect(after('lost', [0])).toEqual(['battle null', 'battle blackout', 'field blackout', 'field null', 'black']);
    // The first battle's and the lesson's scripts go on on the field, won or lost.
    expect(after('lost', [], 'first')).toEqual(['battle null', 'field null']);
    expect(after('lost', [], 'tutorial')).toEqual(['battle null', 'field null']);
    // A trainer's script calls the blackout a few ticks later: no field in between. One that goes on instead gets it back.
    expect(after('lost', [], 'trainer', 'blackout')).toEqual(['battle null', 'battle blackout', 'field blackout', 'field null', 'black']);
    expect(after('lost', [], 'trainer', 'goes-on')).toEqual(['battle null', 'battle blackout', 'field blackout', 'field null']);
  });
});

describe("the field's music comes back with the field", () => {
  const field = (game: ReturnType<typeof setup>['game']) => game.sound.fieldBgm(game.state.player.zone)!;

  it('after the last evolution, not between them', () => {
    const { game } = setup('won', [0, 3]);
    let scenes = 0;
    for (let i = 0; i < 30 && (game.inBattle() || game.app()); i++) {
      expect(game.sound.songs()).toEqual([id('SEQ_ROUTE')]);
      if (game.app()) scenes++;
      game.tick();
    }
    expect(scenes).toBeGreaterThan(3);
    expect(game.sound.songs()).toEqual([field(game)]);
  });

  it("a lost battle's music goes on into the blackout and fades there; the spawn's starts after the text", () => {
    const { game } = setup('lost', []);
    for (let i = 0; i < 30 && game.inBattle(); i++) game.tick();
    game.tick();
    expect(game.blackOutScreen()).not.toBeNull();
    const heard = new Set<string>();
    for (let i = 0; i < 60; i++) {
      for (const s of game.sound.songs()) heard.add(s);
      game.tick();
    }
    expect([...heard]).toEqual([]);
    expect(game.blackOutScreen()?.waiting).toBe(true);
    game.press('a');
    for (let i = 0; i < 60 && game.sound.songs().length === 0; i++) game.tick();
    expect(game.sound.songs()).toEqual([field(game)]);
    expect(game.sound.fadeActive()).toBe(false);
  });

  it("a lost trainer battle's goes on while its script decides: into the blackout, or until the script ends", () => {
    for (const blacksOut of [true, false]) {
      const { game, script, blackOut } = setup('lost', [], 'trainer');
      script.running = true;
      for (let i = 0; i < 30 && game.inBattle(); i++) game.tick();
      for (let i = 0; i < 5; i++) {
        expect(game.sound.songs()).toEqual([id('SEQ_ROUTE')]);
        game.tick();
      }
      if (blacksOut) blackOut();
      script.running = false;
      game.tick();
      expect(game.sound.songs()).toEqual(blacksOut ? [] : [field(game)]);
    }
  });

  it('after a screen with a song of its own, whichever way it closes', () => {
    const { game } = setup('fled', []);
    for (let i = 0; i < 30 && game.inBattle(); i++) game.tick();
    const opened = game.sound.bgmHandles();
    game.openMysteryGift();
    game.sound.playCutsceneBgm(id('SEQ_ROUTE'));
    for (let i = 0; i < 10 && game.app(); i++) game.tick();
    expect(game.app()).toBeNull();
    expect(game.sound.bgmHandles()).toEqual(opened);
  });
});
