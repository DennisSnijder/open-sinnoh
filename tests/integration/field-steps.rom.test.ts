/**
 * What a step, a turn and the field's items do on the real Platinum data (OPENSINNOH_NDS_ROM), through the headless game:
 * poison, walking friendship, the ground's sounds, signs, encounters on a turn and in deep mud, the saving pose, Dig and the
 * Escape Rope, Canalave Gym's planes, and the registered items' messages.
 */
import { describe, expect, it } from 'vitest';
import { setupPokemon, type Matrix, type SaveView, type StartMenuView } from '@opensinnoh/contracts';
import type { Button, Id } from '@opensinnoh/core';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { CountingStubLog, createGame, gameDriver, type Game } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { MapGrid } from '../../packages/world/src/tiles.ts';
import { audioTrace } from '../fixtures/audio.ts';
import { runReplay } from '../replay.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const p = (name: string) => `platinum:${name}` as Id;

async function at(zone: string, x: number, z: number, facing: string, lines: string[] = [], seed = 1) {
  const game = createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });
  await game.loadBattleEngine();
  const text = ['party 0 platinum:SPECIES_BIBAREL 40', ...lines, `warp platinum:MAP_HEADER_${zone} ${x} ${z} ${facing}`, 'until idle', ''].join('\n');
  expect((await runReplay(gameDriver(game), text, { name: zone, registries: game.registries, seed, repeat: false })).error).toBeUndefined();
  wait(game, 20);
  const sounds = audioTrace(game.sound, game.registries, () => game.state.tick);
  return { game, heard: () => sounds.filter((s) => s.op === 'start' && s.handle !== 'cry').map((s) => s.source) };
}

const wait = (game: Game, ticks: number) => {
  for (let i = 0; i < ticks; i++) game.tick();
};
/** Presses a direction for one tick, then lets the step or the turn end. */
const press = (game: Game, dir: Button, ticks = 20) => {
  game.press(dir);
  game.tick();
  game.release(dir);
  wait(game, ticks);
};
const until = (game: Game, done: () => boolean, max = 1500) => {
  for (let i = 0; i < max; i++) {
    if (done()) return;
    game.tick();
  }
  throw new Error('not reached');
};
const sprite = (game: Game) => game.world.view().actors.find((a) => a.localId === 255)!;

/** Tiles of a zone's own land with a behaviour, from its matrix. */
function tiles(game: Game, zone: string, want: (grid: MapGrid, x: number, z: number) => boolean): [number, number][] {
  const rec = game.registries.zones.get(p(`MAP_HEADER_${zone}`))!;
  const matrix = game.registries.matrices.get(rec.matrix) as Matrix;
  const grid = new MapGrid(game.registries, matrix);
  const out: [number, number][] = [];
  matrix.chunks.forEach((chunk, cell) => {
    if (!chunk || (matrix.zones && matrix.zones[cell] !== rec.id)) return;
    const [cx, cz] = [(cell % matrix.width) * 32, Math.floor(cell / matrix.width) * 32];
    for (let z = cz + 1; z < cz + 31; z++) for (let x = cx + 1; x < cx + 31; x++) if (want(grid, x, z)) out.push([x, z]);
  });
  return out;
}
const free = (grid: MapGrid, x: number, z: number) => !grid.blocked(x, z);

describe.skipIf(!ROM)('steps on the field (OPENSINNOH_NDS_ROM)', () => {
  it('a scene on the tile stepped on comes before any button (decomp FieldInput_Process), and before any save', async () => {
    // The rival's scene at Route 201: X opened the menu first, and a save there went on without it.
    for (const button of ['x', 'start', 'y', 'a'] as const) {
      for (const early of [true, false]) {
        const { game } = await at('ROUTE_201', 111, 859, 'up', ['set state repel 250']);
        game.press('up');
        until(game, () => game.state.player.z === 857 && (early || game.world.eventDue()));
        game.press(button);
        for (let i = 0; i < 12 && !game.scripts.running(); i++) {
          expect([game.canSave(), game.app()], button).toEqual([false, null]);
          game.tick();
        }
        wait(game, 20);
        expect([game.scripts.running(), game.app()], button).toEqual([true, null]);
      }
    }
  });

  it('a moment to go on from comes while the player walks without a pause, never one with the last step still unchecked', async () => {
    const { game } = await at('ROUTE_201', 111, 861, 'up', ['set state repel 250']);
    game.press('up');
    const kept: number[] = [];
    while (!game.scripts.running()) {
      game.tick();
      const moment = game.moment();
      if (moment) kept.push(moment.state.player.z);
    }
    // One between every two steps but the last, which starts the scene.
    expect([...new Set(kept)]).toEqual([860, 859, 858]);
    expect(game.moment()).toBeNull();
  });

  it('poison: 1 HP every fourth step with its sound; the last one is kept and CommonScript_FieldEffectPoisonFainted cures it', async () => {
    const { game, heard } = await at('TWINLEAF_TOWN', 111, 880, 'left', ['set state repel 250']);
    const mon = game.state.party[0]!;
    Object.assign(mon, { status: 'poison', hp: 3 });
    const walk = (n: number) => {
      for (let i = 0; i < n; i++) {
        const { x } = game.state.player;
        for (let t = 0; t < 3 && game.state.player.x === x; t++) press(game, game.state.poisonSteps % 2 ? 'right' : 'left');
      }
    };
    walk(3);
    expect([mon.hp, game.state.poisonSteps]).toEqual([3, 3]);
    walk(1);
    expect([mon.hp, game.state.poisonSteps]).toEqual([2, 0]);
    expect(heard().filter((s) => s === 1552)).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(game.save())).state.poisonSteps).toBe(0);
    const before = mon.friendship;
    walk(4);
    expect(game.scripts.view().message?.text).toBeTruthy();
    expect(mon).toMatchObject({ hp: 1, status: 'none' });
    expect(mon.friendship).toBe(before - 5);
  });

  it('friendship: every 128th step the party may like the walk, on the field stream', async () => {
    const { game } = await at('TWINLEAF_TOWN', 111, 880, 'left', ['set state repel 250']);
    const counter = p('VAR_FRIENDSHIP_INCREMENT_STEP_COUNTER');
    for (let i = 1; i < 6; i++) game.state.party.push(setupPokemon(game.state, game.registries, i, p('SPECIES_BIDOOF'), 5));
    const before = game.state.party.map((m) => m.friendship);
    press(game, 'left');
    expect(game.state.vars[counter]).toBe(1);
    game.state.vars[counter] = 127;
    const rng = JSON.stringify(game.state.rng);
    press(game, 'left');
    expect(game.state.vars[counter] ?? 0).toBe(0);
    expect(JSON.stringify(game.state.rng)).toBe(rng);
    const gained = game.state.party.map((m, i) => m.friendship - before[i]!);
    expect(gained.every((n) => n === 0 || n === 1)).toBe(true);
    expect(gained.some((n) => n === 1)).toBe(true);
  });

  it('the ground sounds under the step: snow, puddles, mud and very tall grass, by the sequences of the ROM', async () => {
    const names: [number, string][] = [[1353, 'PL_YUKI'], [1539, 'DP_KAIDAN2'], [1552, 'DP_DOKU2'], [1560, 'DP_JITENSYA'], [1575, 'DP_UG_023'], [1601, 'DP_FOOT3_0'], [1602, 'DP_FOOT3_1'], [1613, 'DP_FW463'], [1616, 'DP_FW104'], [1617, 'DP_ZUPO'], [1618, 'DP_ZUPO2'], [1619, 'DP_KUSA'], [1620, 'DP_SUNA'], [1621, 'DP_MARSH_WALK']];
    const { game } = await at('TWINLEAF_TOWN', 111, 880, 'left');
    for (const [n, name] of names) expect([...game.registries.sequences.values()].find((s) => s.sourceIndex === n)?.id).toBe(p(`SEQ_SE_${name}`));
    for (const [zone, behaviour, sound] of [['ROUTE_217', 'SNOW_DEEP', 1353], ['ROUTE_212_SOUTH', 'PUDDLE', 1601], ['ROUTE_212_SOUTH', 'MUD', 1621], ['ROUTE_210_SOUTH', 'VERY_TALL_GRASS', 1619]] as const) {
      const [spot] = tiles(game, zone, (g, x, z) => g.behaviour(x, z) === behaviour && free(g, x, z) && free(g, x - 1, z) && !g.behaviour(x - 1, z).startsWith('MUD_DEEP'));
      expect(spot, `${zone} has ${behaviour}`).toBeDefined();
      const there = await at(zone, ...spot!, 'left', ['set state repel 250']);
      press(there.game, 'left', 2);
      expect(there.heard(), `${zone} ${behaviour}`).toContain(sound);
    }
  });

  it('a sign of a town opens as the player walks up to it, and stays shut once closed and left', async () => {
    const { game: any } = await at('TWINLEAF_TOWN', 111, 880, 'left');
    const zone = any.registries.zones.get(p('MAP_HEADER_TWINLEAF_TOWN'))!;
    const signs = [
      ...zone.events.objects.filter((o) => typeof o.sprite === 'string' && ((n) => n >= 0x5b && n <= 0x60)(any.registries.sprites.get(o.sprite)?.sourceIndex ?? 0)),
      ...zone.events.bgs.filter((b) => b.sourceType === 1),
    ];
    expect(signs.length).toBeGreaterThan(0);
    const { x, z } = signs[0]!;
    const { game } = await at('TWINLEAF_TOWN', x, z + 2, 'up', ['set state repel 250']);
    press(game, 'up', 30);
    expect(game.state.player).toMatchObject({ x, z: z + 1 });
    const open = () => !!game.scripts.view().message;
    expect(open()).toBe(true);
    // The box closes by walking away (or A), and the player is free.
    for (let i = 0; i < 6 && open(); i++) press(game, 'down', 30);
    expect(open()).toBe(false);
    until(game, () => game.world.idle() && !game.scripts.running());
    wait(game, 30);
    expect(open()).toBe(false);
  });

  it('turning on the spot in tall grass finds wild Pokémon', async () => {
    const { game } = await at('ROUTE_201', 110, 853, 'down');
    const [spot] = tiles(game, 'ROUTE_201', (g, x, z) => g.behaviour(x, z) === 'TALL_GRASS' && free(g, x, z));
    const there = (await at('ROUTE_201', ...spot!, 'down')).game;
    for (let i = 0; i < 400 && !there.battle; i++) press(there, (['left', 'up', 'right', 'down'] as const)[i % 4]!, 3);
    expect(there.state.player).toMatchObject({ x: spot![0], z: spot![1] });
    expect(there.battle).toBeTruthy();
  });

  it('struggling in deep mud with grass finds wild Pokémon, and the battle frees the player', async () => {
    const { game } = await at('GREAT_MARSH_1', 30, 30, 'down');
    let found: [string, [number, number]] | undefined;
    for (const n of [1, 2, 3, 4, 5, 6]) {
      const [spot] = tiles(game, `GREAT_MARSH_${n}`, (g, x, z) => g.behaviour(x, z) === 'MUD_DEEP_WITH_GRASS' && free(g, x, z) && free(g, x, z + 1) && !g.behaviour(x, z + 1).startsWith('MUD_DEEP'));
      if (spot) found ??= [`GREAT_MARSH_${n}`, spot];
    }
    expect(found).toBeDefined();
    const [zone, [x, z]] = found!;
    let battle = false;
    for (let seed = 1; seed <= 150 && !battle; seed++) {
      const { game: marsh, heard } = await at(zone, x, z + 1, 'up', [], seed);
      // A Repel covers the step in, and ends as the mud holds the player.
      marsh.state.repel = 250;
      press(marsh, 'up', 20);
      expect(marsh.state.player).toMatchObject({ x, z });
      expect(heard()).toContain(1617);
      marsh.state.repel = 0;
      for (const dir of ['left', 'right', 'left', 'right'] as const) if (!marsh.battle) press(marsh, dir, 12);
      expect(marsh.state.player).toMatchObject({ x, z });
      battle = !!marsh.battle;
    }
    expect(battle).toBe(true);
  });

  it('saving draws the player with the notebook, on foot only', async () => {
    const { game } = await at('TWINLEAF_TOWN', 111, 880, 'down');
    const start = sprite(game).sprite;
    game.scripts.start({ label: p('CommonScript_SaveGame'), zone: game.state.player.zone, source: 'test' });
    const seen = new Set<string>();
    for (let i = 0; i < 1500 && game.scripts.running(); i++) {
      seen.add(`${sprite(game).sprite} ${sprite(game).pose ?? ''}`);
      if (i % 4 === 0) press(game, 'a', 0);
      else game.tick();
    }
    expect(game.scripts.running()).toBe(false);
    expect([...seen]).toContain('platinum:OBJ_EVENT_GFX_PLAYER_M_SAVE save');
    expect(sprite(game).sprite).toBe(start);
    // The start menu's SAVE too, while it saves: the player opens the notebook and writes on.
    press(game, 'x', 30);
    const save = (game.app() as StartMenuView).entries.findIndex((e) => e.id === 'save');
    game.tap(`entry:${save}`);
    until(game, () => (game.app() as SaveView).app === 'save' && (game.app() as SaveView).message.page === undefined);
    press(game, 'a', 5);
    until(game, () => !!(game.app() as SaveView).message.dial);
    expect(sprite(game).pose).toBe('save');
    const frames = new Set<number>();
    until(game, () => (frames.add(sprite(game).animTick!), (game.app() as SaveView).phase === 'done'));
    expect(frames.size).toBeGreaterThan(8);
    expect(sprite(game).sprite).toBe(start);
    until(game, () => (game.app() as SaveView).message.page === undefined);
    press(game, 'a', 30);
    expect(game.app()).toBeNull();
    expect(sprite(game).sprite).toBe(start);
    game.world.setPlayerState('cycle');
    const bike = sprite(game).sprite;
    game.world.savePose(true);
    expect(sprite(game).sprite).toBe(bike);
  });

  it('the ships in view of another area name the zone they lie in, whose textures they take', async () => {
    const { game } = await at('TWINLEAF_TOWN', 116, 886, 'down');
    const ships = game.world.view().props!.filter((p) => p.prop === 'platinum:prop/34');
    expect(new Set(ships.map((p) => p.zone))).toEqual(new Set(['CANALAVE_CITY', 'IRON_ISLAND', 'FULLMOON_ISLAND', 'NEWMOON_ISLAND'].map((z) => `platinum:MAP_HEADER_${z}`)));
  });

  it("the Battle Tower's two Wi-Fi machines say that there is no data yet", async () => {
    const said: string[] = [];
    for (const x of [17, 21]) {
      const { game } = await at('BATTLE_TOWER', x, 6, 'up');
      press(game, 'a');
      until(game, () => !!game.scripts.view().message, 600);
      wait(game, 200);
      said.push(game.scripts.view().message!.text);
      expect(game.world.fadeState()?.alpha ?? 0).toBe(0);
      until(game, () => (press(game, 'a', 5), !game.scripts.running()), 100);
    }
    expect(said[0]!.length).toBeGreaterThan(10);
    expect(said[0]).toBe(said[1]);
  });

  it('the Escape Rope spins the player out to white with SEQ_SE_DP_KAIDAN2 and lands on foot at the entrance', async () => {
    const { game, heard } = await at('OREBURGH_GATE_1F', 30, 24, 'down', ['give item platinum:ITEM_ESCAPE_ROPE 1']);
    game.state.escapeLocation = { zone: p('MAP_HEADER_ROUTE_203'), x: 246, z: 749, facing: 'right' };
    press(game, 'x', 30);
    for (const id of ['entry:1', 'pocket:0', 'row:0', 'menu:0']) {
      game.tap(id);
      wait(game, 30);
    }
    const facings = new Set<string>();
    const colors = new Set<string>();
    until(game, () => {
      facings.add(sprite(game).facing);
      const fade = game.world.fadeState();
      if (fade && fade.alpha > 0 && game.world.idle() === false) colors.add(fade.color);
      return game.state.player.zone === p('MAP_HEADER_ROUTE_203') && game.world.teleportDone();
    });
    expect(facings.size).toBe(4);
    expect([...colors]).toEqual(['white']);
    expect(heard()).toContain(1539);
    expect(game.state.player).toMatchObject({ x: 246, z: 749 });
  });

  it('Pastoria Gym: a load keeps the player on the water or on the ground under it, on every tile and water level', async () => {
    const { game } = await at('PASTORIA_CITY_GYM', 13, 38, 'up');
    const { state, world } = game;
    const grid = new MapGrid(game.registries, game.registries.matrices.get(game.registries.zones.get(state.player.zone)!.matrix) as Matrix);
    let onWater = 0;
    for (const [pressedButton, water] of [[0, 0], [1, 32], [2, 64]] as const) {
      for (let z = 2; z < 40; z++) {
        for (let x = 1; x < 26; x++) {
          if (grid.blocked(x, z)) continue;
          const ground = grid.terrainHeight(x * 16 + 8, z * 16 + 8, 0) ?? water;
          for (const y of water > ground ? [ground, water] : [ground]) {
            if (y === water) onWater++;
            state.mapFeatures = { kind: 'pastoria-gym', pressedButton };
            Object.assign(state.player, { x, z, y });
            world.enter('load');
            expect([x, z, state.player.y], `water ${water}`).toEqual([x, z, y]);
          }
        }
      }
    }
    expect(onWater).toBeGreaterThan(200);
  });

  it('a warp event on plain ground is only a place to arrive at: no way back down the League, none out of the leader\'s room', async () => {
    // Back in Bertha's room, its opening scene walked the player two tiles up through the open door, into the wall for good.
    for (const [zone, x, z] of [['POKEMON_LEAGUE_ELEVATOR_TO_FLINT_ROOM', 5, 15], ['POKEMON_LEAGUE_ELEVATOR_TO_AARON_ROOM', 5, 15], ['HEARTHOME_CITY_GYM_LEADER_ROOM', 4, 17]] as const) {
      const { game } = await at(zone, x, z, 'left');
      game.press('left');
      wait(game, 6);
      game.release('left');
      wait(game, 60);
      expect([game.state.player.zone, game.state.player.x]).toEqual([p(`MAP_HEADER_${zone}`), x - 1]);
    }
  });

  it('a save made in the wall behind an Elite Four room\'s far door loads on the floor before it, no other place moves', async () => {
    for (const room of ['AARON', 'BERTHA', 'FLINT', 'LUCIAN']) {
      const { game } = await at(`POKEMON_LEAGUE_${room}_ROOM`, 8, 9, 'up');
      const { state, world } = game;
      until(game, () => world.idle() && !game.scripts.running());
      // The opening scene walks two tiles up from where one arrives: from the far door (8, 2), into this tile, walled in.
      expect([state.player.x, state.player.z], room).toEqual([8, 7]);
      const grid = new MapGrid(game.registries, game.registries.matrices.get(game.registries.zones.get(state.player.zone)!.matrix) as Matrix);
      expect(([[8, 1], [7, 0], [9, 0]] as const).every(([x, z]) => grid.blocked(x, z)), `${room}: walled in`).toBe(true);
      const load = (x: number, z: number) => {
        Object.assign(state.player, { x, z });
        world.enter('load');
        wait(game, 30);
        return [state.player.x, state.player.z];
      };
      expect(load(8, 0), room).toEqual([8, 3]);
      press(game, 'down');
      press(game, 'down');
      expect(state.player.z, `${room}: free`).toBe(4);
      for (const [x, z] of [[8, 1], [8, 2], [7, 4], [8, 10]] as const) expect(load(x, z)).toEqual([x, z]);
    }
  });

  it('Canalave Gym draws with its own planes, 100 to 1700', async () => {
    const { game } = await at('CANALAVE_CITY_GYM', 16, 28, 'up');
    expect(game.world.view().features?.clip).toEqual({ near: 100, far: 1700 });
  });

  it('Y: the Seal Case and the Point Card say what they hold, the Pal Pad is refused, the Gracidea opens the party', async () => {
    const { game } = await at('TWINLEAF_TOWN', 111, 880, 'down');
    const says = (item: string) => {
      game.state.registeredItem = p(item);
      press(game, 'y', 60);
      const text = game.scripts.view().message?.text ?? '';
      for (let i = 0; i < 30 && game.scripts.view().message; i++) press(game, 'a', 20);
      return text;
    };
    game.state.sealCase.counts[0] = 7;
    expect(says('ITEM_SEAL_CASE')).toContain('7');
    expect(says('ITEM_POINT_CARD')).toContain('0');
    expect(says('ITEM_PAL_PAD').length).toBeGreaterThan(5);
    game.state.registeredItem = p('ITEM_GRACIDEA');
    press(game, 'y', 30);
    expect(game.app()).toMatchObject({ app: 'party', mode: 'use' });
  });
});
