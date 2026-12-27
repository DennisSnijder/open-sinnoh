/** Pokémon coming into a battle: the colour they come in, their cry and their own movement (fixture pack with an animation script of our own). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPokemon, readPackFolder, type Id } from '@opensinnoh/core';
import { dexOf, newGameRecord, type BattlerView, type Registries } from '@opensinnoh/contracts';
import { CountingStubLog, loadGamePacks } from '@opensinnoh/game';
import { createBattle } from '../index.ts';
import { ballColor } from './entrances.ts';
import { idle } from './idle.ts';

const root = join(import.meta.dirname, '../../../../packs/fixture');
const read = (p: string) => (existsSync(join(root, p)) ? readFileSync(join(root, p), 'utf8') : undefined);
const base = loadGamePacks([readPackFolder(read, 'packs/fixture')]).registries;
const f = (n: string) => `fixture:${n}` as Id;
/** SetStartDelay 30, End: with the fixture's three rows of pictures, 32 ticks. */
const SCRIPT = [31, 30, 0];
const CRY = 5;
const newGame = { ...newGameRecord(base) };
delete newGame.seals;
const registries: Registries = {
  ...base,
  // No ball effects: they need particles.
  newGame: new Map([[newGame.id, newGame]]),
  battleAnimData: new Map([['test:battle_anim_data' as Id, { id: 'test:battle_anim_data' as Id, positions: [], axes: [], backgrounds: [], statChange: [], pokemonAnims: [SCRIPT] }]]),
  pokemonSprites: new Map([...base.pokemonSprites].map(([id, s]) => [id, { ...s, yOffset: 12, front: { ...s.front, cryDelay: CRY }, back: { ...s.back, cryDelay: CRY } }])),
};

describe('entrances', () => {
  const mon = (level: number) => createPokemon(dexOf(registries), { species: f('SPECIES_MOSSLET'), level, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: f('ITEM_CAPTURE_ORB'), heldItem: null, moves: [f('MOVE_BOP')] });
  const cries: { tick: number; species: Id; beside: boolean | undefined }[] = [];
  const ticks: { foe: BattlerView; own: BattlerView }[] = [];
  const b = createBattle({ kind: 'wild', trainers: [], wild: [{ species: f('SPECIES_MOSSLET'), level: 3 }], background: null, terrain: null, time: 'day' }, { registries, party: [mon(30)], bag: {}, pc: { current: { box: 0, name: 'C' }, free: { box: 0, name: 'C' }, metBebe: false }, met: { zone: null, date: null }, player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' }, money: 0, badges: 8, caught: [], seed: 3, textSpeed: 4, log: new CountingStubLog(() => {}), sound: { victory: () => {}, cry: (species, _form, _mod, _pan, _volume, beside) => cries.push({ tick: ticks.length, species, beside }) } });
  while (!b.done()) {
    if (b.view().prompt) b.choose({ kind: 'move', slot: 0 });
    b.step(idle(b));
    const [own, foe] = b.view().battlers;
    ticks.push({ foe: foe!, own: own! });
  }

  it('a wild one slides in half black, then moves and cries as that lifts, before its healthbox', () => {
    const start = ticks.findIndex((t) => t.foe.entrance);
    expect(ticks.slice(0, start).filter((t) => t.foe.visible).every((t) => t.foe.tint?.color === 0 && t.foe.tint.amount === 8)).toBe(true);
    expect(ticks[start]!.foe.dx).toBeCloseTo(0);
    expect(ticks.slice(start, start + 9).map((t) => t.foe.tint?.amount)).toEqual([8, 7, 6, 5, 4, 3, 2, 1, undefined]);
    expect(cries[0]).toEqual({ tick: start + CRY, species: f('SPECIES_MOSSLET'), beside: true });
    const moving = ticks.filter((t) => t.foe.entrance);
    expect(new Set(moving.map((t) => t.foe.entrance!.frame))).toEqual(new Set([0, 1]));
    expect(moving.some((t) => t.foe.healthbox.visible)).toBe(false);
  });

  it('one from its ball grows in the ball’s colour and moves from full size', () => {
    const start = ticks.findIndex((t) => t.own.entrance);
    const growing = ticks.slice(0, start).filter((t) => t.own.visible);
    expect(growing.map((t) => t.own.scale)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => n / 8));
    expect(growing.every((t) => t.own.tint!.amount === 16 && t.own.tint!.color === ballColor(registries.items.get(f('ITEM_CAPTURE_ORB'))!.sourceIndex!))).toBe(true);
    expect(ticks.slice(start, start + 17).map((t) => t.own.tint?.amount ?? 0)).toEqual(Array.from({ length: 17 }, (_, i) => 16 - i));
    expect(cries[1]).toEqual({ tick: start + CRY, species: f('SPECIES_MOSSLET'), beside: true });
  });

  it('the cries of those that come in may sound together; a fainting one cries alone', () => {
    expect(cries.map((c) => c.beside)).toEqual([true, true, false]);
  });

  it('a hovering foe comes down before it sinks', () => {
    const fall = ticks.filter((t) => t.foe.visible && t.foe.dy > 0).map((t) => [t.foe.dy, t.foe.clip]);
    expect(fall.slice(0, 4)).toEqual([[8, 0], [12, 0], [20, 8], [28, 16]]);
    expect(fall).toHaveLength(12);
  });
});
