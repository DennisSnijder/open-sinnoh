/**
 * What a player alone can run into for good, on the real ROM (OPENSINNOH_NDS_ROM): a screen that stays black, hidden items
 * that never come back, and an evolution the trade option could not give.
 */
import { describe, expect, it } from 'vitest';
import type { GameState, SaveEnvelope } from '@opensinnoh/contracts';
import { dexOf, setupPokemon } from '@opensinnoh/contracts';
import { evolutionTarget, type Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { CountingStubLog, createGame, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { romPacks, romSlice } from '../rom.ts';

const p = (id: string) => `platinum:${id}` as Id;
const newGame = (): Game => createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createApp, createBattle, createPoketch, seed: 1, log: new CountingStubLog(() => {}), now: () => '1970-01-01T00:00:00.000Z' });
function arrive(game: Game, zone: string, x: number, z: number, facing: GameState['player']['facing']): void {
  const state = structuredClone(game.snapshot().state);
  Object.assign(state, { player: { zone: p(`MAP_HEADER_${zone}`), x, z, y: 0, facing }, objects: [], follower: null });
  game.load({ format: 'lantern-nds-save', version: 1, savedAt: '1970-01-01T00:00:00.000Z', state } as SaveEnvelope, 'arrival');
  for (let i = 0; i < 200 && !game.canSave(); i++) game.tick();
}

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('a player alone (OPENSINNOH_NDS_ROM)', () => {
  it('the man in the Global Terminal who asks for a greeting gives the screen back', () => {
    const game = newGame();
    const man = game.registries.zones.get(p('MAP_HEADER_GLOBAL_TERMINAL_1F'))!.events.objects.find((o) => /PokemonBreederM$/.test(o.label ?? ''))!;
    arrive(game, 'GLOBAL_TERMINAL_1F', man.x, man.z + 1, 'up');
    let black = false;
    for (let i = 0; i < 2000 && (i < 10 || !game.canSave()); i++) {
      if (i % 8 === 0) game.press('a');
      game.tick();
      game.release('a');
      black ||= game.world.fadeState()?.alpha === 1;
    }
    expect(black, 'YES was the answer').toBe(true);
    expect(game.canSave()).toBe(true);
    expect(game.world.fadeState()?.alpha ?? 0).toBe(0);
  });

  it("days bring back Iron Island's Star Pieces and the meadow's Honey, but not under the player's feet", () => {
    const game = newGame();
    const flags = [...game.registries.zones.values()].flatMap((z) =>
      /_(FLOAROMA_MEADOW|IRON_ISLAND_B1F_RIGHT_ROOM|IRON_ISLAND_B2F_\w+_ROOM)$/.test(z.id) ? z.events.bgs.flatMap((b) => (b.hiddenItem && /_(HONEY_\d|STAR_PIECE(_\d)?)$/.test(b.hiddenItem.flag) ? [{ zone: z.id, flag: b.hiddenItem.flag }] : [])) : [],
    );
    expect(flags).toHaveLength(10);
    const month = (zone: string, x: number, z: number) => {
      arrive(game, zone, x, z, 'down');
      game.setClock('2026-06-01', '12:00');
      for (let i = 0; i < 5; i++) game.tick();
      for (const f of flags) game.state.flags[f.flag] = true;
      for (let day = 2; day <= 30; day++) {
        game.setClock(`2026-06-${String(day).padStart(2, '0')}`, '12:00');
        for (let i = 0; i < 5; i++) game.tick();
      }
      return flags.filter((f) => game.state.flags[f.flag]);
    };
    expect(month('JUBILIFE_CITY', 174, 762)).toEqual([]);
    expect(month('IRON_ISLAND_B2F_LEFT_ROOM', 34, 4).map((f) => f.zone)).toEqual([p('MAP_HEADER_IRON_ISLAND_B2F_LEFT_ROOM'), p('MAP_HEADER_IRON_ISLAND_B2F_LEFT_ROOM')]);
    expect(new Set(month('FLOAROMA_MEADOW', 30, 30).map((f) => f.zone))).toEqual(new Set([p('MAP_HEADER_FLOAROMA_MEADOW')]));
  });

  it('the item of a trade evolution decides beside a level: Slowpoke, and no other species has both', () => {
    const game = newGame();
    const dex = dexOf(game.registries);
    const level = (tradeSubstitute: boolean) => ({ kind: 'level', isNight: false, partySpecies: [], tradeSubstitute }) as const;
    const both = [...game.registries.species.values()].filter((s) => s.evolutions.some((e) => e.method.startsWith('LEVEL')) && s.evolutions.some((e) => e.method.startsWith('TRADE')));
    expect(both.map((s) => s.id)).toEqual([p('SPECIES_SLOWPOKE')]);
    for (const at of [20, 36, 37, 100]) {
      const mon = setupPokemon(game.state, game.registries, 0, p('SPECIES_SLOWPOKE'), at);
      const plain = at >= 37 ? p('SPECIES_SLOWBRO') : undefined;
      expect(evolutionTarget(dex, mon, level(true))?.target).toBe(plain);
      mon.heldItem = p('ITEM_KINGS_ROCK');
      expect(evolutionTarget(dex, mon, level(true))?.target).toBe(p('SPECIES_SLOWKING'));
      expect(evolutionTarget(dex, mon, level(false))?.target).toBe(plain);
    }
  });
});
