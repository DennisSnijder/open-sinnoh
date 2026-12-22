/**
 * Double battles whose turn threw "[Invalid choice] ..." (the sim refuses a choice it is given; found by the `any-*`
 * battle soak) on the real ROM (OPENSINNOH_NDS_ROM), one per cause.
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData, type Pokemon } from '@opensinnoh/core';
import { dexOf, type BattleSetup, type Registries, type Trainer } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import type { Battle as SimBattle } from '@pkmn/sim';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';

const P = (s: string) => `platinum:${s}` as Id;
type Harness = ReturnType<typeof createBattle> & { sim: SimBattle };

describe.skipIf(!ROM)('double battle turns the sim refused (OPENSINNOH_NDS_ROM)', () => {
  let reg: Registries;
  const load = () => (reg ??= loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries);

  const mon = (species: string, level: number, moves: string[], pid = 1): Pokemon =>
    createTrainerPokemon(dexOf(reg), { species: P(`SPECIES_${species}`), level, ivs: 31, pid, otId: 1, moves: moves.map((m) => P(`MOVE_${m}`)) }, 'Lucas', P('ITEM_POKE_BALL'));

  /** A battle against synthetic trainers (the first trainer's record with another party): one is a double trainer, two a pair. */
  function battle(party: Pokemon[], foes: [string, number, string[]][][], bag: Record<string, number> = {}): Harness {
    const base = [...reg.trainers.values()].find((t) => t.party.length && !t.items.length)!;
    const trainers = new Map(reg.trainers);
    const ids = foes.map((mons, i) => {
      const id = P(`TRAINER_TEST_${i}`);
      trainers.set(id, { ...base, id, double: foes.length === 1, party: mons.map(([species, level, moves]) => ({ ...base.party[0]!, species: P(`SPECIES_${species}`), form: 0, level, moves: moves.map((m) => P(`MOVE_${m}`)), item: undefined })) } as Trainer);
      return id;
    });
    const setup: BattleSetup = { kind: 'trainer', topology: foes.length === 1 ? 'double' : 'trainer-pair', trainers: ids, wild: [], background: null, terrain: null, time: 'day' };
    return createBattle(setup, {
      registries: { ...reg, trainers } as Registries,
      party,
      bag: { medicine: Object.entries(bag).map(([item, count]) => ({ item: P(item), count })) },
      pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false },
      met: { zone: null, date: null },
      player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' },
      money: 0,
      badges: 8,
      caught: [],
      seed: 5,
      textSpeed: 1,
      log: new CountingStubLog(() => {}),
    }) as Harness;
  }

  /** Steps to the next prompt, or the end. */
  function next(b: Harness) {
    for (let t = 0; t < 60_000 && !b.done(); t++) {
      b.step({ held: [], pressed: t % 2 ? [] : b.view().prompt ? [] : ['a'], touch: null });
      const p = b.view().prompt;
      if (p) return p;
    }
    return null;
  }

  it('a Pokémon that knows one move and is locked into it (a charged turn, Rollout) gets no command, and no target', () => {
    load();
    const b = battle([mon('WAILORD', 60, ['DIVE']), mon('BLISSEY', 60, ['SPLASH'])], [[['SNORLAX', 60, ['ROLLOUT']], ['SHUCKLE', 60, ['ROLLOUT']]]]);
    expect(next(b)).toMatchObject({ kind: 'command', actor: 0 });
    b.choose({ kind: 'move', slot: 0, target: 1 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 2 });
    b.choose({ kind: 'move', slot: 0 });
    // Wailord is under water: only Blissey is asked.
    expect(next(b)).toMatchObject({ kind: 'command', actor: 2 });
    b.choose({ kind: 'move', slot: 0 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 0 });
    expect(b.sim.turn).toBe(3);
  });

  it('a locked Pokémon goes on when the charge took its last PP', () => {
    load();
    const lead = mon('WAILORD', 60, ['DIVE', 'SPLASH']);
    lead.pp = [1, 0];
    const b = battle([lead, mon('BLISSEY', 60, ['SPLASH'])], [[['SHUCKLE', 60, ['SPLASH']], ['SHUCKLE', 60, ['SPLASH']]]]);
    next(b);
    b.choose({ kind: 'move', slot: 0, target: 1 });
    next(b);
    b.choose({ kind: 'move', slot: 0 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 2 });
    b.choose({ kind: 'move', slot: 0 });
    next(b);
    expect(b.sim.log.filter((l) => l.startsWith('|move|p1a:')).map((l) => l.split('|')[3])).toEqual(['Dive', 'Dive']);
  });

  it('a Pokémon with no PP left struggles on the turn after an item was used', () => {
    load();
    const lead = mon('BLISSEY', 60, ['POUND']);
    lead.pp = [0];
    lead.hp = 10;
    const b = battle([lead, mon('BLISSEY', 60, ['SPLASH'])], [[['SHUCKLE', 60, ['SPLASH']], ['SHUCKLE', 60, ['SPLASH']]]], { ITEM_POTION: 1 });
    next(b);
    b.choose({ kind: 'item', item: P('ITEM_POTION'), target: 0 });
    next(b);
    b.choose({ kind: 'move', slot: 0 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 0 });
    b.choose({ kind: 'move', slot: 0 });
    next(b);
    b.choose({ kind: 'move', slot: 0 });
    next(b);
    expect(b.sim.log.filter((l) => l.startsWith('|move|p1a:')).map((l) => l.split('|')[3])).toEqual(['Struggle']);
  });

  it('two trainers: one’s last Pokémon cannot switch to the other’s (Baton Pass fails, U-turn stays in)', () => {
    load();
    for (const move of ['BATON_PASS', 'U_TURN']) {
      const b = battle([mon('BLISSEY', 100, ['SPLASH']), mon('SHUCKLE', 100, ['SPLASH'])], [[['STARAPTOR', 30, [move]]], [['SHUCKLE', 30, ['SPLASH']], ['SNORLAX', 30, ['SPLASH']]]]);
      for (let i = 0; i < 4; i++) {
        expect(next(b)).toMatchObject({ kind: 'command' });
        b.choose({ kind: 'move', slot: 0 });
      }
      next(b);
      expect(b.sim.turn).toBe(3);
      expect(b.sim.p2.active[0]!.species.name).toBe('Staraptor');
      expect(b.sim.log.filter((l) => l.startsWith('|-fail|p2a:')).length).toBe(move === 'BATON_PASS' ? 2 : 0);
    }
  });

  it('a Revive on the fainted battler that nobody replaced: it stays out for the turn, then is sent out', () => {
    load();
    const lead = mon('WAILMER', 60, ['SELFDESTRUCT']);
    const party = [lead, mon('BLISSEY', 100, ['SPLASH'])];
    const b = battle(party, [[['SHUCKLE', 100, ['SPLASH']], ['SHUCKLE', 100, ['SPLASH']]]], { ITEM_REVIVE: 1 });
    next(b);
    b.choose({ kind: 'move', slot: 0 });
    next(b);
    b.choose({ kind: 'move', slot: 0 });
    // Wailmer is down and nobody is left to come in: Blissey alone commands.
    expect(next(b)).toMatchObject({ kind: 'command', actor: 2 });
    b.choose({ kind: 'item', item: P('ITEM_REVIVE'), target: 0 });
    expect(next(b)).toMatchObject({ kind: 'party', forced: true, actor: 0 });
    expect(b.view().battlers.find((x) => x.battler === 0)!.visible).toBe(false);
    const app = b.app()!;
    expect(app).toMatchObject({ app: 'party-select', forced: true, active: 2, inBattle: 1 });
    expect((app as { party: Pokemon[] }).party[0]!.hp).toBeGreaterThan(0);
    b.choose({ kind: 'switch', slot: 0 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 0 });
    expect(b.view().battlers.find((x) => x.battler === 0)!.visible).toBe(true);
    b.choose({ kind: 'move', slot: 0 });
    expect(next(b)).toMatchObject({ kind: 'command', actor: 2 });
  });
});
