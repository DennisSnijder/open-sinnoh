/**
 * Flower Gift's and Forecast's form change on the real ROM (OPENSINNOH_NDS_ROM; decomp subscript_form_change): the
 * picture's mosaic, the new form, then "{0} transformed!". It was a stub (no picture change, no line) in Gardenia's
 * battle when her Cherrim meets the sun (story cp6).
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type InputFrame, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import type { Battle as SimBattle } from '@pkmn/sim';
import { createBattle } from '../controller.ts';
import { line } from './rom-battle.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;

describe.skipIf(!ROM)('a form change in battle (OPENSINNOH_NDS_ROM)', () => {
  let reg: Registries;
  const load = () => (reg ??= loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries);

  /** The player's Blissey uses `move` against a wild `species`: its form, the largest mosaic seen and the messages. */
  const weather = (species: string, move: string) => {
    load();
    const lead = createTrainerPokemon(dexOf(reg), { species: P('SPECIES_BLISSEY'), level: 100, ivs: 31, pid: 0x10, otId: 1, moves: [P(`MOVE_${move}`)] }, 'Lucas', P('ITEM_POKE_BALL'));
    const stubs: string[] = [];
    const b = createBattle(
      { kind: 'wild', trainers: [], wild: [{ species: P(`SPECIES_${species}`), level: 30 }], background: null, terrain: null, time: 'day' },
      { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 1, log: new CountingStubLog((key) => stubs.push(key)) },
    );
    const messages: string[] = [];
    let mosaic = 0;
    const untilPrompt = () => {
      for (let i = 0; i < 30000; i++) {
        b.step(IDLE);
        const v = b.view();
        mosaic = Math.max(mosaic, v.battlers[1]!.mosaic ?? 0);
        if (v.message?.done && messages.at(-1) !== v.message.text) messages.push(v.message.text);
        if (v.prompt) return;
      }
      throw new Error('the battle never reached a prompt');
    };
    untilPrompt();
    // The wild Pokémon only splashes (its own weather move would change the form again).
    const sim = (b as unknown as { sim: SimBattle }).sim;
    const splash = sim.dex.moves.get('splash');
    const slot = { move: splash.name, id: splash.id, pp: 40, maxpp: 40, target: splash.target, disabled: false, disabledSource: '', used: false };
    sim.p2.active[0]!.moveSlots = [slot] as never;
    (sim.p2.active[0] as unknown as { baseMoveSlots: unknown[] }).baseMoveSlots = [{ ...slot }];
    b.choose({ kind: 'move', slot: 0 });
    untilPrompt();
    const foe = b.view().battlers[1]!;
    return { form: foe.form, mosaic, after: foe.mosaic, messages, stubs };
  };

  it('Cherrim in the sun: Sunshine form after the mosaic, "The wild CHERRIM transformed!", no stub', () => {
    const r = weather('CHERRIM', 'SUNNY_DAY');
    expect(r.form).toBe(1);
    expect(r.mosaic).toBe(16);
    expect(r.after).toBeUndefined();
    expect(r.messages).toContainEqual(expect.stringMatching(line('PokemonTransformed', 'Wild')));
    expect(r.stubs.filter((k) => k.includes('formechange'))).toEqual([]);
  });

  it('Castform in the rain: its rainy form (form 2)', () => {
    const r = weather('CASTFORM', 'RAIN_DANCE');
    expect(r.form).toBe(2);
  });
});
