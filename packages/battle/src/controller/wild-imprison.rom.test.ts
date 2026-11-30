/**
 * The player's Imprison against a wild Pokémon on the real ROM (OPENSINNOH_NDS_ROM): the sealed move is not usable
 * for the wild AI (decomp: a uniformly random usable move), though the sim's request does not show it as disabled
 * (it hides Imprison from the last Pokémon a side has). Picking it threw "[Unavailable choice] ... is disabled".
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type InputFrame, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import type { Battle as SimBattle, Pokemon as SimMon } from '@pkmn/sim';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;
type Harness = ReturnType<typeof createBattle> & { sim: SimBattle };

describe.skipIf(!ROM)('a wild Pokémon under the player’s Imprison (OPENSINNOH_NDS_ROM)', () => {
  let reg: Registries;
  const load = () => (reg ??= loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries);

  it('never picks the sealed move: every turn runs, and the wild Pokémon uses only its other move', () => {
    load();
    const used: string[] = [];
    for (const seed of [1, 2, 3, 4]) {
      const lead = createTrainerPokemon(dexOf(reg), { species: P('SPECIES_BLISSEY'), level: 100, ivs: 31, pid: seed, otId: 1, moves: [P('MOVE_IMPRISON'), P('MOVE_GROWL'), P('MOVE_SPLASH')] }, 'Lucas', P('ITEM_POKE_BALL'));
      const b = createBattle(
        { kind: 'wild', trainers: [], wild: [{ species: P('SPECIES_BIDOOF'), level: 50 }], background: null, terrain: null, time: 'day' },
        { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed, textSpeed: 1, log: new CountingStubLog(() => {}) },
      ) as Harness;
      // The wild Bidoof knows Growl (which Imprison seals) and Tail Whip.
      const foe = () => b.sim.p2.active[0]! as SimMon;
      let turn = 0;
      for (let t = 0; t < 400_000 && !b.done() && turn < 10; t++) {
        b.step(IDLE);
        if (b.view().prompt?.kind !== 'command') continue;
        if (turn === 0) {
          const slots = ['growl', 'tailwhip'].map((id) => {
            const m = b.sim.dex.moves.get(id);
            return { move: m.name, id: m.id, pp: 30, maxpp: 30, target: m.target, disabled: false, disabledSource: '', used: false };
          });
          foe().moveSlots = slots as never;
          (foe() as { baseMoveSlots: unknown[] }).baseMoveSlots = slots.map((s) => ({ ...s }));
        }
        // Imprison first, then Splash.
        b.choose({ kind: 'move', slot: turn === 0 ? 0 : 2 });
        turn++;
      }
      expect(turn).toBe(10);
      used.push(...b.sim.log.filter((l) => l.startsWith('|move|p2a:')).map((l) => l.split('|')[3]!));
    }
    // Turn 1: Imprison goes first (Blissey is faster), so the Bidoof's choice that turn is already sealed too.
    expect(new Set(used)).toEqual(new Set(['Tail Whip']));
  });
});
