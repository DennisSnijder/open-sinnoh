/**
 * What the player's lead and party bring to a wild battle's Pokémon and take from its end, on the fixture pack (no ROM):
 * Compound Eyes, Synchronize and Cute Charm on the wild Pokémon (core wild-lead.ts), and Pokérus after it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPokemon, monGender, natureIndex, readPackFolder, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, type InputFrame } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { createBattle } from './index.ts';

const root = join(import.meta.dirname, '../../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const registries = loadGamePacks([readPackFolder(read, 'packs/fixture')]).registries;
const dex = dexOf(registries);
const f = (n: string) => `fixture:${n}` as Id;
const IDLE: InputFrame = { held: [], pressed: [], touch: null };

const mon = (over: Partial<Pokemon> = {}): Pokemon => ({ ...createPokemon(dex, { species: f('SPECIES_MOSSLET'), level: 30, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB'), moves: [f('MOVE_BOP')] }), ...over });
const battle = (party: Pokemon[], seed: number) =>
  createBattle({ kind: 'wild', trainers: [], wild: [{ species: f('SPECIES_SKYLET'), level: 5 }], background: null, terrain: null, time: 'day' }, {
    registries, party, bag: {}, pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false }, met: { zone: null, date: null },
    player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' }, money: 3000, badges: 0, caught: [], seed, textSpeed: 4, log: new CountingStubLog(() => {}),
  });
const N = 200;
/** The wild Pokémon of `N` battles. */
const met = (ability: string | null) => {
  const party = [mon(ability ? { ability: f(`ABILITY_${ability}`) } : {})];
  return Array.from({ length: N }, (_, i) => (battle(party, i + 1) as unknown as { foe: { party: Pokemon[] } }).foe.party[0]!);
};
const share = (mons: Pokemon[], is: (m: Pokemon) => boolean) => mons.filter(is).length / N;

describe('the lead of a wild battle', () => {
  it('Compound Eyes: 80% hold an item, not 55%', () => {
    const held = (ability: string | null) => share(met(ability), (m) => m.heldItem !== null);
    expect(held(null)).toBeCloseTo(0.55, 1);
    expect(held('COMPOUND_EYES')).toBeCloseTo(0.8, 1);
  });

  it('Synchronize: half with its nature; Cute Charm: two in three of the other gender, and the rest as ever', () => {
    const own = (ability: string | null) => share(met(ability), (m) => natureIndex(dex, m.pid) === natureIndex(dex, 0x1234));
    expect(own('SYNCHRONIZE') - own(null)).toBeGreaterThan(0.25);
    const other = monGender(dex, mon()) === 'female' ? 'male' : 'female';
    const others = (ability: string | null) => share(met(ability), (m) => monGender(dex, m) === other);
    // 2/3 of them, and half of the other third.
    expect(others(null)).toBeCloseTo(0.5, 0.8);
    expect(others('CUTE_CHARM')).toBeGreaterThan(0.75);
  });

  it('Pokérus goes on to the next Pokémon after about a third of the battles', () => {
    let spread = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const b = battle([mon({ pokerus: 0x13 }), mon()], seed);
      for (let i = 0; i < 5000 && !b.done(); i++) {
        b.step(IDLE);
        if (b.view().prompt?.kind === 'command') b.choose({ kind: 'run' });
      }
      if (b.done()!.party[1]!.pokerus === 0x13) spread++;
    }
    expect(spread).toBeGreaterThan(3);
    expect(spread).toBeLessThan(18);
  });
});
