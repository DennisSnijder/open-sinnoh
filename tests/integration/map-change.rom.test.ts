/**
 * Every kind of walked map change on the real maps (OPENSINNOH_NDS_ROM): how the screen closes and opens, where the player
 * ends up, and that the map opens once the old song has faded out, or at once when both maps share it. The other kinds
 * (scripts, Fly, Teleport, Dig, the boats, a blackout) are packages/world/src/map-change.test.ts and the system replays'.
 */
import { describe, expect, it } from 'vitest';
import type { Button, Id } from '@opensinnoh/core';
import { CountingStubLog, createGame, gameDriver } from '@opensinnoh/game';
import { createBattle } from '@opensinnoh/battle';
import { createApp } from '@opensinnoh/menus';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld, gridOffset, MapGrid } from '@opensinnoh/world';
import { runReplay } from '../replay.ts';
import { ROM, romPacks, romSlice } from '../rom.ts';

const p = (name: string) => `platinum:MAP_HEADER_${name}` as Id;
const newGame = () =>
  createGame({ packs: romPacks(romSlice().pack), createWorld, createScriptRunner, createBattle, createApp, seed: 1, log: new CountingStubLog(() => {}), now: () => '2009-03-22T12:00:00Z' });

/** Walks `dir` from a tile until the map has changed and the player is free: the fades by map, the end, the ticks the screen stayed closed. */
async function change(zone: string, x: number, z: number, dir: Button) {
  const game = newGame();
  const text = [`warp ${p(zone)} ${x} ${z} ${dir}`, 'until idle', ''].join('\n');
  expect((await runReplay(gameDriver(game), text, { name: zone, registries: game.registries, seed: 1, repeat: false })).error).toBeUndefined();
  for (let i = 0; i < 30; i++) game.tick();
  const song = game.sound.currentBgm();
  const fades = { out: new Set<string>(), in: new Set<string>() };
  let [started, opened, closed] = [-1, -1, 0];
  let hidden = false;
  game.press(dir);
  for (let i = 0; i < 400; i++) {
    game.tick();
    if (started < 0 && !game.world.warpDone()) {
      started = i;
      game.release(dir);
    }
    const there = game.state.player.zone !== p(zone);
    const fade = game.world.fadeState();
    if (fade?.alpha === 1) closed++;
    else if (fade) fades[there ? 'in' : 'out'].add([fade.color, fade.shape].filter(Boolean).join(' '));
    if (there && fade && fade.alpha < 1) {
      if (opened < 0) opened = i;
      hidden ||= !game.world.view().actors[0]!.visible;
    }
    if (there && game.world.warpDone()) break;
  }
  const { player } = game.state;
  expect(game.world.warpDone()).toBe(true);
  return {
    out: [...fades.out].join(', '),
    in: [...fades.in].join(', '),
    at: `${player.zone.slice(p('').length)} ${player.x} ${player.z} ${player.facing}`,
    hidden,
    ticks: opened - started,
    closed,
    newSong: game.sound.currentBgm() !== song,
  };
}

describe.skipIf(!ROM)('map changes on Platinum data (OPENSINNOH_NDS_ROM)', () => {
  it.each([
    ['a door in', 'JUBILIFE_CITY', 180, 777, 'up', { out: 'black', in: 'black', at: 'JUBILIFE_CITY_POKECENTER_1F 8 12 up', hidden: false }],
    ['a mat to a door', 'JUBILIFE_CITY_POKECENTER_1F', 8, 12, 'down', { out: 'black', in: 'black middle', at: 'JUBILIFE_CITY 180 777 down', hidden: true }],
    ['a mat to a mouth', 'TRAINERS_SCHOOL', 7, 11, 'down', { out: 'black', in: 'black bottom', at: 'JUBILIFE_CITY 168 777 down', hidden: true }],
    ['a gate to the east', 'ROUTE_218_GATE_TO_JUBILIFE_CITY', 10, 7, 'right', { out: 'black', in: 'black right', hidden: false }],
    ['a gate to the west', 'ROUTE_218_GATE_TO_CANALAVE_CITY', 1, 7, 'left', { out: 'black', in: 'black left', hidden: false }],
    ['into a cave facing south', 'OREBURGH_CITY', 301, 795, 'down', { out: 'black circle', in: 'black', at: 'OREBURGH_MINE_B1F 11 2 down', hidden: true }],
    ['out of a cave facing north', 'OREBURGH_MINE_B1F', 11, 2, 'up', { out: 'white', in: 'white', at: 'OREBURGH_CITY 301 795 up', hidden: false }],
    ['deeper into a cave', 'OREBURGH_MINE_B1F', 12, 21, 'down', { out: 'black', in: 'black', at: 'OREBURGH_MINE_B2F 15 2 down', hidden: true }],
    ['stairs', 'POKETCH_CO_1F', 6, 3, 'right', { out: 'black', in: 'black', hidden: false }],
    ['an escalator', 'JUBILIFE_CITY_POKECENTER_1F', 3, 10, 'left', { out: 'black', in: 'black', hidden: false }],
    ['a warp panel', 'GLOBAL_TERMINAL_1F', 16, 5, 'up', { out: 'black', in: 'black', hidden: false }],
  ] as const)('%s', async (_, zone, x, z, dir, want) => {
    const got = await change(zone, x, z, dir);
    expect(got).toMatchObject(want);
    // The screen stays closed for the old song's 40 ticks, and only for another song (an escalator is black for
    // the rest of its ride).
    if (got.newSong) expect(got.ticks).toBeGreaterThanOrEqual(40);
    else expect(got.closed).toBeLessThan(15);
  }, 60_000);

  it('every arrival by a warp entered facing south has room to walk out', () => {
    const reg = newGame().registries;
    const grid = (id: Id) => new MapGrid(reg, reg.matrices.get(reg.zones.get(id)!.matrix)!, gridOffset(reg, id));
    const stuck: string[] = [];
    let arrivals = 0;
    for (const zone of reg.zones.values()) {
      if (!zone.id.startsWith('platinum:')) continue;
      for (const w of zone.events.warps) {
        const to = w.toZone === 'dynamic' ? undefined : reg.zones.get(w.toZone);
        const there = to?.events.warps[w.toWarp];
        if (!to || !there || !/^WARP_(ENTRANCE_)?SOUTH$/.test(grid(zone.id).behaviour(w.x, w.z))) continue;
        arrivals++;
        if (grid(to.id).blocked(there.x, there.z + 1)) stuck.push(`${zone.id} ${w.x},${w.z}`);
      }
    }
    expect(arrivals).toBeGreaterThan(300);
    // Maps nothing leads to.
    expect(stuck.map((s) => s.slice(p('').length))).toEqual(['ETERNA_CITY_DP_GYM 16,29', 'UNUSED_SUNYSHORE_CITY_HOUSE_1 4,8', 'UNUSED_SUNYSHORE_CITY_HOUSE_2 4,8']);
  });
});
