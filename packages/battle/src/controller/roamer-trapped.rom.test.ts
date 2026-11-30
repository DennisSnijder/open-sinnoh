/**
 * A roamer trapped by the player's Pokémon on the real ROM (OPENSINNOH_NDS_ROM): its escape fails, and from then on it
 * fights with its own moves. The sim's next request still listed the escape slot of the failed turn; the wild AI
 * picked it as a fifth move, which the sim refused (Sentry OPEN-SINNOH-G: "Your ARTICUNO doesn't have a move 5").
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type InputFrame, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;
const IVS = { hp: 10, attack: 11, defense: 12, speed: 31, spAttack: 14, spDefense: 15 };

describe.skipIf(!ROM)('a trapped roamer fights with its own moves (OPENSINNOH_NDS_ROM)', () => {
  let reg: Registries;
  const load = () => (reg ??= loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries);

  it('after Mean Look, every turn runs: the roamer never picks the failed escape', () => {
    load();
    const turns: number[] = [];
    for (const [seed, roamer] of [
      [1, 'ARTICUNO'],
      [2, 'ZAPDOS'],
      [3, 'MOLTRES'],
      [4, 'CRESSELIA'],
      [5, 'MESPRIT'],
      [6, 'ARTICUNO'],
    ] as const) {
      const lead = createTrainerPokemon(dexOf(reg), { species: P('SPECIES_BLISSEY'), level: 100, ivs: 31, pid: seed, otId: 1, moves: [P('MOVE_MEAN_LOOK'), P('MOVE_SPLASH')] }, 'Lucas', P('ITEM_POKE_BALL'));
      const b = createBattle(
        { kind: 'wild', trainers: [], wild: [{ species: P(`SPECIES_${roamer}`), level: 60, roamer: { pid: seed * 7919, ivs: IVS, hp: 150, status: 'none' } }], background: null, terrain: null, time: 'day' },
        { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed, textSpeed: 1, log: new CountingStubLog(() => {}) },
      );
      let turn = 0;
      for (let t = 0; t < 400_000 && !b.done() && turn < 12; t++) {
        b.step(IDLE);
        if (b.view().prompt?.kind !== 'command') continue;
        // Mean Look first, then Splash: the roamer's own moves run while it stays trapped.
        b.choose({ kind: 'move', slot: turn === 0 ? 0 : 1 });
        turn++;
      }
      turns.push(turn);
    }
    expect(turns).toEqual([12, 12, 12, 12, 12, 12]);
  });
});
