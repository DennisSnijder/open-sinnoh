/**
 * RUN of a trapped Pokémon (OPENSINNOH_NDS_ROM; decomp Battler_IsTrappedMsg): the reason is shown and the command card
 * comes back, with no turn and no escape attempt spent. A Smoke Ball and Run Away flee all the same.
 */
import { describe, expect, it } from 'vitest';
import { createTrainerPokemon, type Id, type PackData } from '@opensinnoh/core';
import { dexOf, type InputFrame, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import type { Battle as SimBattle } from '@pkmn/sim';
import { ROM, romSlice } from '../../../../tests/rom.ts';
import { createBattle } from '../controller.ts';
import { BattleText, pages } from '../messages.ts';

const IDLE: InputFrame = { held: [], pressed: [], touch: null };
const P = (s: string) => `platinum:${s}` as Id;

/** The player's Pokémon, the wild one, a volatile put on the player's, and the refusal's line (null: it gets away). */
const CASES: [title: string, own: { species: string; ability?: string; item?: string }, wild: { species: string; ability?: string }, volatile: string | null, line: 'ability' | 'stuck' | null][] = [
  ['Shadow Tag', { species: 'SNORLAX' }, { species: 'WOBBUFFET', ability: 'SHADOW_TAG' }, null, 'ability'],
  ['Shadow Tag against Shadow Tag', { species: 'WOBBUFFET', ability: 'SHADOW_TAG' }, { species: 'WOBBUFFET', ability: 'SHADOW_TAG' }, null, null],
  ['Arena Trap', { species: 'SNORLAX' }, { species: 'DIGLETT', ability: 'ARENA_TRAP' }, null, 'ability'],
  ['Arena Trap under a flying Pokémon', { species: 'STARAPTOR' }, { species: 'DIGLETT', ability: 'ARENA_TRAP' }, null, null],
  ['Magnet Pull on Steel', { species: 'STEELIX' }, { species: 'MAGNEMITE', ability: 'MAGNET_PULL' }, null, 'ability'],
  ['Mean Look', { species: 'SNORLAX' }, { species: 'MAGIKARP' }, 'trapped', 'stuck'],
  ['Wrap', { species: 'SNORLAX' }, { species: 'MAGIKARP' }, 'partiallytrapped', 'stuck'],
  ['Ingrain', { species: 'SNORLAX' }, { species: 'MAGIKARP' }, 'ingrain', 'stuck'],
  ['a Smoke Ball', { species: 'SNORLAX', item: 'SMOKE_BALL' }, { species: 'MAGIKARP' }, 'trapped', null],
  ['Run Away', { species: 'RATTATA', ability: 'RUN_AWAY' }, { species: 'WOBBUFFET', ability: 'SHADOW_TAG' }, null, null],
];

describe.skipIf(!ROM)('RUN of a trapped Pokémon (OPENSINNOH_NDS_ROM)', () => {
  it.each(CASES)('%s', (_, own, wild, volatile, line) => {
    const reg: Registries = loadGamePacks([(romSlice() as { pack: PackData }).pack]).registries;
    const lead = createTrainerPokemon(dexOf(reg), { species: P(`SPECIES_${own.species}`), level: 100, ivs: 31, pid: 0x10, otId: 1, moves: [P('MOVE_SPLASH')] }, 'Lucas', P('ITEM_POKE_BALL'));
    if (own.ability) lead.ability = P(`ABILITY_${own.ability}`);
    if (own.item) lead.heldItem = P(`ITEM_${own.item}`);
    const b = createBattle(
      { kind: 'wild', trainers: [], wild: [{ species: P(`SPECIES_${wild.species}`), level: 5, moves: [P('MOVE_SPLASH')] }], background: null, terrain: null, time: 'day' },
      { registries: reg, party: [lead], bag: {}, pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Lucas', gender: 'male', trainerId: 1, rival: 'Barry' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 1, log: new CountingStubLog(() => {}) },
    ) as ReturnType<typeof createBattle> & { sim: SimBattle };
    const said: string[] = [];
    const untilPrompt = () => {
      b.step(IDLE);
      for (let i = 0; i < 30000 && !b.view().prompt && !b.done(); i++) {
        b.step(IDLE);
        const m = b.view().message;
        if (m?.done && said.at(-1) !== m.text) said.push(m.text);
      }
    };
    untilPrompt();
    const me = b.sim.p1.active[0]!;
    const foe = b.sim.p2.active[0]!;
    if (wild.ability) foe.setAbility(wild.ability.replaceAll('_', '').toLowerCase());
    if (volatile) me.addVolatile(volatile, foe);
    const turn = b.sim.turn;
    b.choose({ kind: 'run' });
    untilPrompt();
    const text = new BattleText(reg);
    const name = (id: Id) => reg.species.get(id)!.name;
    if (!line) {
      expect(b.done()?.outcome).toBe('fled');
      const how = own.item ? text.get('PokemonFledUsingItsItem', [name(lead.species), reg.items.get(lead.heldItem!)!.name]) : own.ability === 'RUN_AWAY' ? text.get('PokemonFledUsingItsAbility', [name(lead.species), reg.abilities.get(lead.ability!)!.name]) : text.get('GotAwaySafely');
      return expect(said.at(-1)).toBe(pages(how, [])[0]);
    }
    const expected =
      line === 'ability' ? text.get('PokemonPreventsEscapeWithAbility', [name(P(`SPECIES_${wild.species}`)), reg.abilities.get(P(`ABILITY_${wild.ability}`))!.name], 'Wild') : text.get('CantEscape2');
    expect(said).toEqual(expect.arrayContaining(pages(expected, [])));
    expect(b.view().prompt).toMatchObject({ kind: 'command' });
    expect(b.sim.turn).toBe(turn);
    expect((b as unknown as { runAttempts: number }).runAttempts).toBe(0);
  }, 60_000);
});
