/**
 * Cheats on the real ROM (OPENSINNOH_NDS_ROM): "Walk through walls" with a Pokémon following in a town, a cave, a house, two
 * gyms, by a bridge and between two maps, a game saved inside a wall and gone on with, and the way out ("Last Pokémon
 * Center") from there; a random walk through walls over some of Sinnoh; shiny wild Pokémon with the values of any other.
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { dexOf, setupPokemon, type GameState } from '@opensinnoh/contracts';
import { createPokemon, isShiny, Prng, type Button, type Id } from '@opensinnoh/core';
import { CountingStubLog, createGame, gameDriver, saveFromJson, saveToJson, type Game } from '@opensinnoh/game';
import { createApp, createPoketch } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { runReplay } from '../replay.ts';
import { romPacks, romSlice } from '../rom.ts';
import { resolveReplay } from '../rom-replays/sys-replays.ts';

const Z = (n: string) => `platinum:MAP_HEADER_${n}` as Id;
const DIRS: Button[] = ['up', 'down', 'left', 'right'];

function newGame(): Game {
  const { pack } = romSlice();
  return createGame({ packs: romPacks(pack), createWorld, createScriptRunner, createApp, createBattle, createPoketch, seed: 1, log: new CountingStubLog(() => {}), now: () => '1970-01-01T00:00:00.000Z' });
}
/** The game at a place with a Pokémon, its scenes on arrival seen, cheats as given. */
function place(game: Game, base: GameState, zone: Id, x: number, z: number, cheats: Partial<NonNullable<GameState['cheats']>> = { walls: true, noWild: true }) {
  const state = structuredClone(base);
  state.player = { zone, x, z, y: 0, facing: 'down' };
  state.party = [setupPokemon(state, game.registries, 0, 'platinum:SPECIES_BIDOOF' as Id, 30, [])];
  state.cheats = { on: true, since: '2009-03-22', ...cheats };
  for (const row of game.registries.zones.get(zone)!.mapScripts.onFrame) state.vars[row.var] = 0x7fff;
  game.load({ format: 'lantern-nds-save', version: 1, savedAt: 'x', state }, 'arrival');
  for (let i = 0; i < 200 && !game.canSave(); i++) game.tick();
}
const where = (g: Game) => `${g.state.player.zone} ${g.state.player.x},${g.state.player.z}`;
/** One step that way: the tile (or the map) changes, or nothing in 60 ticks. */
function step(g: Game, dir: Button): boolean {
  const from = where(g);
  g.press(dir);
  let ticks = 0;
  while (ticks++ < 60 && where(g) === from) g.tick();
  g.release(dir);
  // A scene on the way is read to its end.
  for (let i = 0; i < 2000 && !g.canSave(); i++) {
    if (i % 20 === 19) g.press('a');
    g.tick();
    g.release('a');
  }
  return where(g) !== from;
}
const tick = (g: Game, n: number) => {
  for (let i = 0; i < n; i++) g.tick();
};
const onTop = (g: Game) => g.world.view().actors.some((a) => a.onTop);

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)('cheats (OPENSINNOH_NDS_ROM)', () => {
  /** Where, from which tile, and the way through what is solid there. */
  const TRIPS: [string, Id, number, number, [Button, number][]][] = [
    ['a town', Z('JUBILIFE_CITY'), 180, 757, [['down', 6], ['right', 14]]],
    ['a cave', Z('OREBURGH_GATE_1F'), 11, 12, [['up', 4], ['left', 4], ['down', 5]]],
    ['a house', Z('TWINLEAF_TOWN_PLAYER_HOUSE_1F'), 7, 9, [['up', 9], ['right', 6], ['down', 5]]],
    ['a gym', Z('OREBURGH_CITY_GYM'), 5, 4, [['up', 4], ['left', 5], ['down', 9]]],
    ['a gym of flowers', Z('ETERNA_CITY_GYM'), 11, 26, [['up', 5], ['left', 5], ['up', 5]]],
    ['a bridge', Z('ROUTE_206'), 302, 690, [['down', 4], ['left', 5], ['down', 5], ['right', 9]]],
    ['two maps', Z('ROUTE_201'), 111, 850, [['left', 3], ['down', 16]]],
  ];
  it.each(TRIPS)('through the walls of %s, saved and gone on with inside one, and out with Last Pokémon Center', (name, zone, x, z, way) => {
    const game = newGame();
    const base = structuredClone(game.state);
    place(game, base, zone, x, z);
    let buried = 0;
    const zones = new Set<Id>();
    for (const [dir, n] of way) {
      for (let i = 0; i < n; i++) {
        expect(step(game, dir), `${where(game)} ${dir}`).toBe(true);
        zones.add(game.state.player.zone);
        if (!onTop(game)) continue;
        buried++;
        // Saved here, closed and gone on with: the same place, and the walk goes on.
        if (buried % 3 === 1) {
          const saved = saveToJson(game.save());
          const at = where(game);
          game.load(saveFromJson(saved));
          tick(game, 40);
          expect(where(game)).toBe(at);
          expect(onTop(game)).toBe(true);
        }
      }
    }
    expect(buried).toBeGreaterThan(0);
    if (name === 'two maps') expect(zones.size).toBeGreaterThan(1);
    // The way out, from inside a wall when the way ends in one.
    game.press('x');
    game.tick();
    game.release('x');
    tick(game, 20);
    const entries = (game.app() as unknown as { entries: { id: string }[] }).entries;
    game.tap(`entry:${entries.findIndex((e) => e.id === 'options')}`);
    tick(game, 10);
    expect(game.app()!.app).toBe('options');
    game.tap('cheat:center');
    for (let i = 0; i < 600 && !(game.canSave() && game.state.player.zone === Z('TWINLEAF_TOWN')); i++) game.tick();
    expect(game.state.player).toMatchObject({ zone: Z('TWINLEAF_TOWN'), x: 116, z: 886 });
    expect(onTop(game)).toBe(false);
  });

  it('the same ways without the cheat end at the first wall', () => {
    const game = newGame();
    const base = structuredClone(game.state);
    for (const [name, zone, x, z, way] of TRIPS) {
      place(game, base, zone, x, z, { noWild: true });
      expect(way.every(([dir, n]) => Array.from({ length: n }, () => step(game, dir)).every(Boolean)), name).toBe(false);
      expect(onTop(game)).toBe(false);
    }
  });

  it('a walk at random through the walls of twenty places never breaks the game, saves inside them too', () => {
    const game = newGame();
    const base = structuredClone(game.state);
    const rng = new Prng(7);
    const pick = (n: number) => rng.next() % n;
    const zones = ['SENDOFF_SPRING', 'FLOAROMA_TOWN_POKECENTER_1F', 'SNOWPOINT_CITY', 'SUNYSHORE_CITY', 'CANALAVE_CITY', 'MT_CORONET_1F_SOUTH', 'ROUTE_210_NORTH', 'ROUTE_216', 'VICTORY_ROAD_1F', 'IRON_ISLAND_B1F_LEFT_ROOM', 'OLD_CHATEAU', 'PASTORIA_CITY_GYM', 'VEILSTONE_CITY_GYM', 'SNOWPOINT_CITY_GYM', 'TEAM_GALACTIC_HQ_1F', 'WAYWARD_CAVE_1F', 'ROUTE_222', 'HEARTHOME_CITY', 'SOLACEON_RUINS_1F', 'BATTLE_FRONTIER'].map(Z).filter((zone) => game.registries.zones.get(zone)?.events.warps.length);
    expect(zones.length).toBeGreaterThan(14);
    let buried = 0;
    for (const zone of zones) {
      const w = game.registries.zones.get(zone)!.events.warps[0]!;
      place(game, base, zone, w.x, w.z + 1);
      for (let i = 0; i < 60; i++) {
        const dir = DIRS[pick(4)]!;
        game.press(dir);
        tick(game, 8 * (1 + pick(5)));
        game.release(dir);
        if (pick(4) === 0) {
          game.press('a');
          tick(game, 2);
          game.release('a');
        }
        if (onTop(game)) buried++;
        if (i % 20 === 19 && game.canSave() && game.state.player.zone !== Z('DISTORTION_WORLD_1F')) {
          const at = where(game);
          game.load(saveFromJson(saveToJson(game.save())));
          expect(where(game), zone).toBe(at);
        }
      }
    }
    expect(buried).toBeGreaterThan(100);
  });

  it('the Distortion World and the Underground keep their walls: the same keys lead the same way with the cheat', async () => {
    const way = async (setup: string, walls: boolean) => {
      const game = newGame();
      const result = await runReplay(gameDriver(game), `${setup}\n`, { registries: game.registries, resolve: resolveReplay, seed: 1, name: 'cheats.replay', repeat: false });
      expect(result.error).toBeUndefined();
      if (walls) game.state.cheats = { on: true, since: '2009-03-22', walls: true };
      const rng = new Prng(3);
      const tiles: string[] = [];
      let bumps = 0;
      for (let i = 0; i < 400; i++) {
        const dir = DIRS[rng.next() % 4]!;
        const from = where(game);
        game.press(dir);
        tick(game, 24);
        game.release(dir);
        tick(game, 8);
        tiles.push(where(game));
        if (where(game) === from) bumps++;
        expect(onTop(game)).toBe(false);
      }
      return { tiles, bumps };
    };
    for (const setup of ['warp platinum:MAP_HEADER_DISTORTION_WORLD_1F 55 40 down\nset var platinum:VAR_DISTORTION_WORLD_PROGRESS 1\nuntil idle 20000', 'from parts/underground-down.replay']) {
      const plain = await way(setup, false);
      expect(new Set(plain.tiles).size, setup).toBeGreaterThan(10);
      expect(plain.bumps, setup).toBeGreaterThan(10);
      expect((await way(setup, true)).tiles, setup).toEqual(plain.tiles);
    }
  }, 120_000);

  it('in the grass of Route 202: shiny and caught at once, with the values and moves of any wild one', async () => {
    const catches = async (cheats: string, seed: number) => {
      const game = newGame();
      const text = `party 0 platinum:SPECIES_TURTWIG 12\ngive item platinum:ITEM_POKE_BALL 50\nwarp platinum:MAP_HEADER_ROUTE_202 178 829 up\nset state cheats ${cheats}\nuntil idle\nuntil wild platinum:SPECIES_BIDOOF up down 20000\nbattle catch platinum:ITEM_POKE_BALL 20000\nuntil idle 20000\n`;
      const result = await runReplay(gameDriver(game), text, { registries: game.registries, seed, name: 'cheats', repeat: false });
      expect(result.error).toBeUndefined();
      const caught = game.state.party[1]!;
      const balls = game.state.bag.balls!.find((b) => b.item === 'platinum:ITEM_POKE_BALL')!.count;
      return { caught, balls, game };
    };
    for (const seed of [1, 2, 3]) {
      const { caught, balls, game } = await catches('{"on":true,"since":"2009-03-22","catch":true,"shiny":true}', seed);
      expect(balls).toBe(49);
      expect(isShiny(caught.otId, caught.pid)).toBe(true);
      // Its trainer, ID and the rest are the player's: the same Pokémon made from its PID and IVs has the same stats and moves.
      const dex = dexOf(game.registries);
      const twin = createPokemon(dex, { species: caught.species, level: caught.level, pid: caught.pid, ivs: caught.ivs, otId: game.state.trainerId, otName: game.state.names.player, otGender: game.state.gender, ball: caught.ball });
      expect(Object.values(caught.ivs).every((n) => n >= 0 && n <= 31)).toBe(true);
      expect([caught.otId, caught.stats, caught.moves, caught.ability]).toEqual([twin.otId, twin.stats, twin.moves, twin.ability]);
    }
    const plain = await catches('{"on":false,"since":"2009-03-22","catch":true,"shiny":true}', 1);
    expect(isShiny(plain.caught.otId, plain.caught.pid)).toBe(false);
  }, 120_000);
});
