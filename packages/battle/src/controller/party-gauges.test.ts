/** The rows of Poké Balls in a battle, and what a Pokémon comes back in with (fixture pack, no ROM). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPokemon, readPackFolder, type Id, type Pokemon } from '@opensinnoh/core';
import { dexOf, type Battle, type BattleSetup, type BattleView, type PartyGaugeView } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { createBattle } from '../index.ts';
import { idle } from './idle.ts';

const root = join(import.meta.dirname, '../../../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const registries = loadGamePacks([readPackFolder(read, 'packs/fixture')]).registries;
const dex = dexOf(registries);
const f = (n: string) => `fixture:${n}` as Id;
const mon = (species: string, level = 30, o: Partial<Pokemon> = {}): Pokemon => ({ ...createPokemon(dex, { species: f(species), level, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB'), heldItem: null }), ...o });
function battle(party: Pokemon[], extra: Partial<BattleSetup>): Battle {
  const setup: BattleSetup = { kind: 'trainer', trainers: [], wild: [], background: null, terrain: null, time: 'day', ...extra };
  return createBattle(setup, { registries, party, bag: {}, pc: { current: { box: 0, name: 'CRATE 1' }, free: { box: 0, name: 'CRATE 1' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 4, log: new CountingStubLog(() => {}), options: { scene: false, style: 'set' } });
}
/** The views up to the next prompt. */
function run(b: Battle): BattleView[] {
  const views: BattleView[] = [];
  do {
    b.step(idle(b));
    views.push(b.view());
  } while (!b.view().prompt && !b.done());
  return views;
}
/** The balls at rest, from the first slot: the sheet's still pictures (a start's row ends on the other side's roll). */
const KINDS: Record<number, string> = { 0: 'alive', 1: 'status', 2: 'fainted', 3: 'alive', 4: 'status', 5: 'fainted', 6: 'none' };
const balls = (g: PartyGaugeView) => g.sprites.slice(1).map((s) => KINDS[s.anim]);
const rows = (views: BattleView[], side: 'player' | 'enemy') => views.flatMap((v) => (v.partyGauges ?? []).filter((g) => g.side === side));

describe('the party gauges in a battle', () => {
  it('a trainer battle starts with both, gone with each side’s send-out; no wild one does', () => {
    const party = [mon('SPECIES_MOSSLET', 30, { hp: 0 }), mon('SPECIES_DRIPLING'), mon('SPECIES_SKYLET', 30, { isEgg: true }), mon('SPECIES_EMBERKIT', 30, { status: 'burn' })];
    const views = run(battle(party, { trainers: [f('TRAINER_ACE')] }));
    // The one that leads trades places with the fainted first; the egg is left out.
    expect(balls(rows(views, 'player')[60]!)).toEqual(['alive', 'fainted', 'status', 'none', 'none', 'none']);
    expect(balls(rows(views, 'enemy')[60]!)).toEqual(['alive', 'alive', 'none', 'none', 'none', 'none']);
    const upTo = (side: 'player' | 'enemy') => views.map((v) => !!v.partyGauges?.some((g) => g.side === side)).lastIndexOf(true);
    const sentOut = (battler: number) => views.findIndex((v) => v.battlers[battler]!.healthbox.visible);
    expect(upTo('enemy')).toBeLessThan(sentOut(0));
    expect(upTo('player')).toBeGreaterThan(sentOut(1));
    expect(views.at(-1)!.partyGauges).toBeUndefined();
    expect(run(battle(party, { kind: 'wild', wild: [{ species: f('SPECIES_SKYLET'), level: 3 }] })).some((v) => v.partyGauges)).toBe(false);
  });

  it('two enemy trainers share a row, three each', () => {
    const views = run(battle([mon('SPECIES_MOSSLET'), mon('SPECIES_DRIPLING')], { trainers: [f('TRAINER_PAIR_A'), f('TRAINER_PAIR_B')], topology: 'trainer-pair' }));
    expect(balls(rows(views, 'enemy')[60]!)).toEqual(['alive', 'alive', 'none', 'alive', 'alive', 'none']);
  });

  it('a switch shows it before the send-out, in a wild battle too, and the Pokémon comes back as it left', () => {
    const b = battle([mon('SPECIES_MOSSLET', 5), mon('SPECIES_DRIPLING', 5), mon('SPECIES_SKYLET', 5, { hp: 0 })], { kind: 'wild', wild: [{ species: f('SPECIES_BURROWBIT'), level: 6 }] });
    run(b);
    b.choose({ kind: 'move', slot: 0 });
    run(b);
    const left = b.view().battlers[0]!;
    expect(left.hp).toBeLessThan(left.maxHp);
    b.choose({ kind: 'switch', slot: 1 });
    const views = run(b);
    expect(balls(rows(views, 'player')[20]!)).toEqual(['alive', 'alive', 'fainted', 'none', 'none', 'none']);
    expect(views.some((v) => v.partyGauges && v.battlers[0]!.visible)).toBe(false);
    b.choose({ kind: 'switch', slot: 0 });
    const back = run(b).find((v) => v.battlers[0]!.name === left.name && v.battlers[0]!.visible && !v.partyGauges && v.battlers[0]!.healthbox.visible)!;
    expect(back.battlers[0]!.hp).toBe(left.hp);
  });
});
