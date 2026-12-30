/**
 * A status cured by a held berry or by Refresh on the real ROM (OPENSINNOH_NDS_ROM). The sim logs both cures with no
 * source of their own (a berry's right after its eaten line, Refresh's after the move); they were stubs with no message,
 * and a berry's sleep cure read as a plain wake-up. The DS names the berry ("X's Pecha Berry cured its poison!") and
 * says Refresh's "X's status returned to normal!" (decomp subscript_recover_psn_prz_brn; story cp6, Cheryl's Chansey).
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type InputFrame, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import type { Battle as SimBattle, Pokemon as SimMon } from '@pkmn/sim';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { line } from './rom-battle.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;
type Harness = ReturnType<typeof createBattle> & { sim: SimBattle };

describe.skipIf(!ROM)('a status cure has its line (OPENSINNOH_NDS_ROM)', () => {
  let reg: Registries;
  const load = () => (reg ??= loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries);

  /** Blissey holding `berry` (and knowing `own`) against a faster wild Gengar that knows only `foeMove`; the messages of the first turn. */
  const firstTurn = (berry: string | null, foeMove: string, own = 'SPLASH'): { messages: string[]; stubs: string[] } => {
    load();
    const lead = createTrainerPokemon(dexOf(reg), { species: P('SPECIES_BLISSEY'), level: 100, ivs: 31, pid: 0x10, otId: 1, moves: [P(`MOVE_${own}`)], ...(berry ? { item: P(`ITEM_${berry}`) } : {}) }, 'Lucas', P('ITEM_POKE_BALL'));
    const stubs: string[] = [];
    const b = createBattle(
      { kind: 'wild', trainers: [], wild: [{ species: P('SPECIES_GENGAR'), level: 100 }], background: null, terrain: null, time: 'day' },
      { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 1, log: new CountingStubLog((key) => stubs.push(key)) },
    ) as Harness;
    const messages: string[] = [];
    const untilPrompt = () => {
      for (let i = 0; i < 30000; i++) {
        b.step(IDLE);
        const m = b.view().message;
        if (m?.done && messages.at(-1) !== m.text) messages.push(m.text);
        if (b.view().prompt) return;
      }
      throw new Error('the battle never reached a prompt');
    };
    untilPrompt();
    const foe = b.sim.p2.active[0]! as SimMon;
    const move = b.sim.dex.moves.get(foeMove);
    const slot = { move: move.name, id: move.id, pp: 40, maxpp: 40, target: move.target, disabled: false, used: false };
    foe.moveSlots = [slot] as never;
    (foe as { baseMoveSlots: unknown[] }).baseMoveSlots = [{ ...slot }];
    messages.length = 0;
    b.choose({ kind: 'move', slot: 0 });
    untilPrompt();
    return { messages, stubs };
  };

  it('Pecha Berry: "its Pecha Berry cured its poison", no stub', () => {
    const { messages, stubs } = firstTurn('PECHA_BERRY', 'toxic');
    expect(messages.some((m) => line('PokemonsItemCuredItsPoison', 'Ally').test(m))).toBe(true);
    expect(stubs.filter((k) => k.includes('curestatus'))).toEqual([]);
  });

  it('Chesto Berry: the berry woke it up, not a plain wake-up', () => {
    const { messages } = firstTurn('CHESTO_BERRY', 'spore');
    expect(messages.some((m) => line('PokemonsItemWokeItUp', 'Ally').test(m))).toBe(true);
  });

  it('Refresh: "its status returned to normal", no stub', () => {
    const { messages, stubs } = firstTurn(null, 'toxic', 'REFRESH');
    expect(messages.some((m) => line('PokemonsStatusReturnedToNormal', 'Ally').test(m))).toBe(true);
    expect(stubs.filter((k) => k.includes('curestatus'))).toEqual([]);
  });
});
