/** A battle's arena and platforms: the game's by its rule, and a mod's own (`BattleBackground.terrain`, 0.94.0). */
import { describe, expect, it } from 'vitest';
import type { Id } from '@opensinnoh/core';
import type { BattleBackground, BattleTerrain, Registries, Zone } from '@opensinnoh/contracts';
import { battleScene, zoneBattleScene } from './battle-setup.ts';
import { f, mon, newState, registries, setup } from './testing.ts';

const arenas = (...ids: [id: string, terrain?: string][]) => new Map(ids.map(([id, terrain]) => [id as Id, { id: id as Id, ...(terrain ? { terrain: terrain as Id } : {}) } as BattleBackground]));
const platforms = (...ids: string[]) => new Map(ids.map((id) => [id as Id, { id: id as Id } as BattleTerrain]));
const reg: Registries = {
  ...registries,
  battleBackgrounds: arenas(['fixture:BACKGROUND_PLAIN'], ['fixture:BACKGROUND_CITY'], ['fixture:BACKGROUND_WATER'], ['duel:BACKGROUND_STARS'], ['duel:BACKGROUND_CITY'], ['duel:BACKGROUND_RING', 'duel:TERRAIN_RING']),
  battleTerrains: platforms('fixture:TERRAIN_PLAIN', 'fixture:TERRAIN_BUILDING', 'fixture:TERRAIN_GRASS', 'fixture:TERRAIN_WATER', 'duel:TERRAIN_BUILDING', 'duel:TERRAIN_RING'),
};
const zone = (battleBackground?: string) => ({ battleBackground }) as unknown as Zone;
const scene = (arena: string, tile = 'NONE', surfing = false, from = reg) => {
  const s = zoneBattleScene(from, zone(arena), tile, surfing, 'day');
  return [s.background, s.terrain];
};

describe('the scene of a battle', () => {
  it("the game's arenas stand as its rule has them", () => {
    for (const arena of [undefined, 'fixture:BACKGROUND_PLAIN', 'fixture:BACKGROUND_CITY'])
      for (const tile of ['NONE', 'TALL_GRASS', 'WATER_RIVER'])
        for (const surfing of [false, true]) expect(zoneBattleScene(reg, zone(arena), tile, surfing, 'night')).toEqual(battleScene(zone(arena), tile, surfing, 'night'));
  });

  it("a mod's arena of any name has the game's platforms: the tile's, else the plain ones", () => {
    expect(scene('duel:BACKGROUND_STARS')).toEqual(['duel:BACKGROUND_STARS', 'fixture:TERRAIN_PLAIN']);
    expect(scene('duel:BACKGROUND_STARS', 'TALL_GRASS')).toEqual(['duel:BACKGROUND_STARS', 'fixture:TERRAIN_GRASS']);
    expect(scene('duel:BACKGROUND_STARS', 'WATER_RIVER', true)).toEqual(['fixture:BACKGROUND_WATER', 'fixture:TERRAIN_WATER']);
    // One named after an arena of the game keeps its own platforms of the game's name.
    expect(scene('duel:BACKGROUND_CITY')).toEqual(['duel:BACKGROUND_CITY', 'duel:TERRAIN_BUILDING']);
  });

  it('its own platforms hold on every tile, but not on the water', () => {
    for (const tile of ['NONE', 'TALL_GRASS', 'CAVE_FLOOR']) expect(scene('duel:BACKGROUND_RING', tile)).toEqual(['duel:BACKGROUND_RING', 'duel:TERRAIN_RING']);
    expect(scene('duel:BACKGROUND_RING', 'WATER_RIVER')).toEqual(['duel:BACKGROUND_RING', 'fixture:TERRAIN_WATER']);
    expect(scene('duel:BACKGROUND_RING', 'WATER_RIVER', true)).toEqual(['fixture:BACKGROUND_WATER', 'fixture:TERRAIN_WATER']);
  });

  it("platforms patched onto the game's arenas count, on the water's too", () => {
    const patched = { ...reg, battleBackgrounds: new Map([...reg.battleBackgrounds, ...arenas(['fixture:BACKGROUND_CITY', 'duel:TERRAIN_RING'], ['fixture:BACKGROUND_WATER', 'duel:TERRAIN_RING'])]) };
    expect(scene('fixture:BACKGROUND_CITY', 'NONE', false, patched)).toEqual(['fixture:BACKGROUND_CITY', 'duel:TERRAIN_RING']);
    expect(scene('fixture:BACKGROUND_PLAIN', 'WATER_RIVER', true, patched)).toEqual(['fixture:BACKGROUND_WATER', 'duel:TERRAIN_RING']);
  });

  it("scripted battles start in a mod's arena; a honey tree's stays the game's plain one", () => {
    const state = newState('ROUTE_W', 4, 6, 'right');
    state.party.push(mon('SPECIES_MOSSLET', 5));
    const zones = new Map([...registries.zones].map(([id, z]) => [id, { ...z, battleBackground: 'duel:BACKGROUND_RING' as Id }]));
    const g = setup(state, { regs: { ...reg, zones } });
    g.world.startBattle({ kind: 'trainer', trainers: [], wild: [] });
    expect(g.battles.at(-1)).toMatchObject({ background: 'duel:BACKGROUND_RING', terrain: 'duel:TERRAIN_RING' });
    g.world.startBattle({ kind: 'wild', trainers: [], wild: [], honeyTree: true });
    expect(g.battles.at(-1)).toMatchObject({ background: f('BACKGROUND_PLAIN'), terrain: f('TERRAIN_PLAIN') });
  });
});
