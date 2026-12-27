import { describe, expect, it } from 'vitest';
import { newRoamerState, setupPokemon, type AppHost, type CreateApp, type CreateBattle, type CreateContestMoveAnimation, type CreateScriptRunner, type SaveEnvelope, type ScriptSaves } from '@opensinnoh/contracts';
import { newUnderground, type ClockTime, type Id } from '@opensinnoh/core';
import { createGame, memoryDevice, type GameDevice, type GameOptions, type SaveFrom } from './game.ts';
import { CountingStubLog } from './stub-log.ts';
import { createFakeScriptRunner, createFakeWorld } from '../test/fakes.ts';
import { readPack } from '../test/packs.ts';

/** A game on an idle field whose hosts (scripts' saves, the apps' host) the test calls itself. */
function setup(extra: Partial<GameOptions> = {}) {
  const written: SaveEnvelope[] = [];
  const refused: [string, SaveFrom][] = [];
  const device: GameDevice = {
    ...memoryDevice(),
    persist: (save) => void written.push(save),
    saveRefused: (e, from) => (refused.push([e.message, from]), 'the player reads this'),
  };
  let saves!: ScriptSaves;
  let host!: AppHost;
  const createScriptRunner: CreateScriptRunner = (d) => {
    saves = d.saves!;
    return { ...createFakeScriptRunner(d), start() {}, runImmediate() {} };
  };
  const createApp: CreateApp = (_request, d) => {
    host = d.host;
    return { step: () => null, view: () => ({ app: 'start-menu' }) as never };
  };
  const game = createGame({ packs: [readPack('fixture')], createWorld: createFakeWorld, createScriptRunner, createApp, device, seed: 7, log: new CountingStubLog(() => {}), now: () => 'now', ...extra });
  const mon = () => setupPokemon(game.state, game.registries, 0, 'fixture:SPECIES_EMBERKIT' as Id, 5);
  game.state.party = [mon()];
  game.state.vars['fixture:VAR_ROOM_INTRO' as Id] = 1;
  const openMenu = () => {
    game.press('x');
    game.tick();
    game.release('x');
  };
  return { game, written, refused, saves: () => saves, host: () => host, openMenu };
}

describe('a save is checked before it replaces the last one', () => {
  it("the start menu's SAVE and a script's: a state that would not load is not written, and the device words it", () => {
    const f = setup();
    f.openMenu();
    f.host().save();
    expect(f.saves().write()).toBe(true);
    expect(f.written).toHaveLength(2);
    const last = f.game.state.party[0]!;
    last.hp = last.stats.hp + 1;
    expect(() => f.host().save()).toThrow('the player reads this');
    expect(f.saves().write()).toBe(false);
    expect(f.written).toHaveLength(2);
    expect(f.refused).toEqual([
      [expect.stringContaining('hp is above the max HP'), 'menu'],
      [expect.stringContaining('hp is above the max HP'), 'script'],
    ]);
    // Sound again: saved again.
    last.hp = last.stats.hp;
    expect(f.saves().write()).toBe(true);
    expect(f.written).toHaveLength(3);
  });

  it('a refused first save leaves the game without one', () => {
    const f = setup();
    f.game.state.party[0]!.level = 0;
    expect(f.saves().write()).toBe(false);
    expect(f.saves().exists()).toBe(false);
  });
});

describe('one rule for "can save"', () => {
  it('save() refuses whenever canSave() does: the held Y of the item wheel too', () => {
    const device = memoryDevice({ itemWheel: 0 });
    const { game } = setup({ device });
    game.state.registeredWheel = ['fixture:ITEM_TONIC' as Id];
    expect(game.canSave()).toBe(true);
    game.press('y');
    game.tick();
    expect(game.canSave()).toBe(false);
    expect(() => game.save()).toThrow('cannot save while Y is held');
  });
});

describe('the days the game was closed', () => {
  it('pass as the days it was open do: Pokérus, the TV, the Underground, the roamers, the clock', () => {
    const start: ClockTime = { date: '2026-10-14', hour: 12, minute: 0, second: 0 };
    const later: ClockTime = { ...start, date: '2026-10-16' };
    let clock = start;
    const { game } = setup({ clock: () => clock });
    const s = game.state;
    s.party[0]!.pokerus = 0x14;
    s.tv.pending.bp = 40;
    s.roamers = newRoamerState();
    s.underground = newUnderground(5);
    s.underground.respawn = false;
    const saved = game.save();
    const what = () => {
      const { party, tv, underground, gameTime, flags, vars, rng } = game.save().state;
      return structuredClone({ party, tv, underground, gameTime, flags, vars, rng });
    };
    clock = later;
    game.tick();
    const open = what();
    expect(open.party[0]!.pokerus).toBe(0x12);
    expect(open.tv.pending.bp).toBe(0);
    expect(open.underground!.respawn).toBe(true);
    game.load(saved);
    expect(what()).toEqual(open);
  });
});

describe('a part in its own chunk that failed to load', () => {
  const blip = <T>(part: T, fails: number) => {
    let n = 0;
    return { load: () => (n++ < fails ? Promise.reject(new Error('blip')) : Promise.resolve(part)), tries: () => n };
  };
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const createBattle: CreateBattle = () => ({ step() {}, app: () => null, done: () => null, onScreen: () => [], view: () => ({ battlers: [] }) }) as never;

  /** Starts a wild battle through the world's battle host. */
  function battleGame(fails: number) {
    let start!: () => void;
    const chunk = blip(createBattle, fails);
    const { game } = setup({
      loadBattle: chunk.load,
      createWorld: (d) => {
        start = () => d.battles.start({ kind: 'wild', trainers: [], wild: [{ species: 'fixture:SPECIES_EMBERKIT' as Id, level: 3 }], topology: 'single' } as never);
        return createFakeWorld(d);
      },
    });
    return { game, start: () => start(), chunk };
  }

  it('the battle engine: the next battle loads it again and goes on', async () => {
    const { game, start, chunk } = battleGame(1);
    await expect(game.loadBattleEngine()).rejects.toThrow('blip');
    start();
    game.tick();
    await settle();
    game.tick();
    expect(chunk.tries()).toBe(2);
    expect(game.battle).not.toBeNull();
  });

  it('the battle engine: a second failure stops the game at the battle, never a frozen one', async () => {
    const { game, start } = battleGame(2);
    await expect(game.loadBattleEngine()).rejects.toThrow('blip');
    start();
    await settle();
    expect(() => game.tick()).toThrow('battle engine failed to load: blip');
  });

  it("the contests' animations: the next contest loads them again; a second failure is loud", async () => {
    for (const fails of [1, 2]) {
      const chunk = blip((() => ({})) as unknown as CreateContestMoveAnimation, fails);
      let steps = 0;
      let app: string | null = null;
      const { game } = setup({
        createBattle,
        loadContestAnimation: chunk.load,
        createScriptRunner: (d) => {
          const r = createFakeScriptRunner(d);
          return { ...r, start() {}, runImmediate() {}, running: () => app !== null, view: () => ({ ...r.view(), app: app ? { app } : null }) as never };
        },
        createApp: () => ({ step: () => (steps++, null), view: () => ({ app: 'contest' }) as never }),
      });
      await expect(game.loadBattleEngine()).rejects.toThrow('blip');
      app = 'contest';
      game.tick();
      await settle();
      if (fails === 2) expect(() => game.tick()).toThrow('contest animations failed to load: blip');
      else {
        game.tick();
        expect(steps).toBe(1);
      }
      expect(chunk.tries()).toBe(2);
    }
  });
});
