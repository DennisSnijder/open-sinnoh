/**
 * The field's music on the real ROM (OPENSINNOH_NDS_ROM), as field_bgm.c chooses it: what the sound system asks to play
 * and when, for Surf, the Bicycle, the Cycling Road, CONTINUE, and the places freed from Team Galactic. Johto's part needs
 * the HeartGold ROM too.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { setupPokemon, type GameState } from '@opensinnoh/contracts';
import type { Id, PackData } from '@opensinnoh/core';
import { CountingStubLog, createGame, type Game } from '@opensinnoh/game';
import { createScriptRunner } from '@opensinnoh/vm';
import { createWorld } from '@opensinnoh/world';
import { ALT_MUSIC } from '../../packages/game/src/alt-music.ts';
import { johtoGame } from '../johto-game.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { romSlice } from '../rom.ts';

const P = (name: string) => `platinum:${name}` as Id;
const SEQ = (name: string) => P(`SEQ_${name}`);

/** The rows of the alternative music table for one game's zones, each checked against the ROM's records. */
function altMusicRows(game: Game, namespace: 'platinum' | 'hgss'): number {
  const { zones, flags, sequences } = game.registries;
  let n = 0;
  for (const [zone, rows] of ALT_MUSIC) {
    if (!zone.startsWith(`${namespace}:`)) continue;
    expect(zones.has(zone), zone).toBe(true);
    for (const { flag, day, night } of rows) {
      expect([flags.has(flag), sequences.has(day), sequences.has(night)], flag).toEqual([true, true, true]);
      n++;
    }
  }
  return n;
}

/** A game with its music's starts, and the player put into a zone as a map change or a continued save does. */
function player(game: Game) {
  const played: { tick: number; seq: Id }[] = [];
  game.audioOutput = { send: (c) => void (c.op === 'start' && c.handle === 'field-bgm' && played.push({ tick: game.state.tick, seq: c.seq })) };
  const settle = () => {
    for (let i = 0; i < 400 && !(game.world.idle() && !game.snapshot().scriptRunning); i++) game.tick();
  };
  const enter = (zone: Id, x: number, z: number, edit: (s: GameState) => void = () => {}, entry: 'arrival' | 'load' = 'arrival') => {
    const state = structuredClone(game.state);
    state.player = { ...state.player, zone, x, z, facing: 'left' };
    state.objects = [];
    edit(state);
    game.load({ format: 'lantern-nds-save', version: 1, savedAt: 'test', state }, entry);
    settle();
  };
  const reload = () => {
    const save = JSON.parse(JSON.stringify(game.save()));
    played.length = 0;
    game.load(save);
    return played.map((p) => p.seq);
  };
  const walk = (dir: 'up' | 'down' | 'left' | 'right', done: () => boolean) => {
    game.press(dir);
    for (let i = 0; i < 400 && !done(); i++) game.tick();
    game.release(dir);
    expect(done()).toBe(true);
    settle();
  };
  return { game, played, enter, reload, walk, settle };
}

describe.skipIf(!process.env.OPENSINNOH_NDS_ROM)("the field's music (OPENSINNOH_NDS_ROM)", () => {
  let pack: PackData;
  beforeAll(() => {
    ({ pack } = romSlice());
  });
  const platinum = () => player(createGame({ packs: [pack], createWorld, createScriptRunner, seed: 1, log: new CountingStubLog(() => {}), now: () => '2026-01-01T00:00:00.000Z' }));

  it("Surf's theme fades in at the cut-in, comes back on CONTINUE, and the lake's returns ashore", () => {
    const { game, played, enter, reload, walk, settle } = platinum();
    game.wildBattles = 'flee';
    const freed = (s: GameState) => {
      s.party = [setupPokemon(s, game.registries, 0, P('SPECIES_BIBAREL'), 30, [P('MOVE_SURF')])];
      s.badges = [P('BADGE_ID_FEN')];
      s.vars[P('VAR_LAKE_VERITY_PROF_ROWAN_STATE')] = 1;
      s.flags[P('FLAG_HIDE_LAKE_VERITY_TEAM_GALACTIC')] = true;
      s.flags[P('FLAG_ALT_MUSIC_LAKE_VERITY')] = true;
    };
    enter(P('MAP_HEADER_LAKE_VERITY'), 50, 36, freed);
    expect(played.at(-1)!.seq).toBe(SEQ('D_LAKE'));
    played.length = 0;
    const from = game.state.tick;
    game.world.surf(0);
    settle();
    game.advance(60);
    expect(played.map((p) => p.seq)).toEqual([SEQ('NAMINORI')]);
    expect(played[0]!.tick - from).toBe(60);
    expect(game.state.playerState).toBe('surf');
    expect(reload()).toEqual([SEQ('NAMINORI')]);
    settle();
    played.length = 0;
    walk('right', () => game.state.playerState === 'walk');
    game.advance(60);
    expect(played.map((p) => p.seq)).toEqual([SEQ('D_LAKE')]);
    expect(reload()).toEqual([SEQ('D_LAKE')]);
  });

  it.each([['NORTH', 'down'], ['SOUTH', 'up']] as const)("out of the %s gate Cycling Road plays the Bicycle's theme, on CONTINUE too; the gate has the route's", (gate, out) => {
    const { game, played, enter, reload, walk } = platinum();
    const [zone, road] = [P(`MAP_HEADER_ROUTE_206_CYCLING_ROAD_${gate}_GATE`), P('MAP_HEADER_ROUTE_206')];
    const exit = game.registries.zones.get(zone)!.events.warps.find((w) => w.toZone === road)!;
    enter(zone, exit.x, exit.z + (out === 'down' ? -1 : 1), (s) => void (s.playerState = 'cycle'));
    expect(played.at(-1)!.seq).toBe(SEQ('ROAD_D_D'));
    walk(out, () => game.state.player.zone === road);
    expect(played.at(-1)!.seq).toBe(SEQ('PL_BICYCLE'));
    expect(reload().at(-1)).toBe(SEQ('PL_BICYCLE'));
  });

  it("CONTINUE on the Bicycle plays its theme; through a door, the place's own music plays", () => {
    const { game, played, enter, reload, walk } = platinum();
    const city = game.registries.zones.get(P('MAP_HEADER_JUBILIFE_CITY'))!;
    const door = city.events.warps.find((w) => w.toZone === P('MAP_HEADER_JUBILIFE_CITY_POKECENTER_1F'))!;
    enter(city.id, door.x, door.z + 1);
    expect(played.at(-1)!.seq).toBe(city.music.day);
    game.world.setPlayerState('cycle');
    expect(reload()).toEqual([SEQ('BICYCLE')]);
    walk('up', () => game.state.player.zone !== city.id);
    expect(played.at(-1)!.seq).toBe(game.registries.zones.get(game.state.player.zone)!.music.day);
    walk('down', () => game.state.player.zone === city.id);
    expect(played.at(-1)!.seq).toBe(city.music.day);
  });

  it("every zone, flag and piece of Platinum's alternative music is in the ROM, and plays by day and by night", () => {
    const { game, played, enter } = platinum();
    expect(altMusicRows(game, 'platinum')).toBe(23);
    const music = (zone: string, set: string[]) => {
      enter(P(`MAP_HEADER_${zone}`), 8, 8, (s) => {
        for (const f of Object.keys(s.flags)) if (f.includes('ALT_MUSIC')) delete s.flags[f as Id];
        for (const f of set) s.flags[P(`FLAG_ALT_MUSIC_${f}`)] = true;
      });
      return played.at(-1)!.seq;
    };
    expect(music('GALACTIC_HQ_1F', [])).toBe(SEQ('D_GINLOBBY'));
    expect(music('GALACTIC_HQ_1F', ['GALACTIC_HQ_1F'])).toBe(SEQ('D_AGITO'));
    expect(music('GALACTIC_HQ_1F', ['GALACTIC_HQ_1F', 'GALACTIC_HQ'])).toBe(SEQ('CITY07_D'));
    expect(music('TEAM_GALACTIC_ETERNA_BUILDING_1F', [])).toBe(SEQ('D_GINLOBBY'));
    expect(music('TEAM_GALACTIC_ETERNA_BUILDING_1F', ['GALACTIC_ETERNA_BUILDING'])).toBe(SEQ('CITY04_D'));
    game.setClock(undefined, '22:00');
    expect(music('VALLEY_WINDWORKS_BUILDING', ['VALLEY_WINDWORKS_BUILDING'])).toBe(SEQ('ROAD_C_N'));
  });
});

describe.skipIf(!JOHTO_ROMS)("Johto's music (both ROMs)", () => {
  it('every zone, flag and piece of the Radio Tower under Team Rocket is in the ROM', () => {
    expect(altMusicRows(johtoGame(1), 'hgss')).toBe(7);
  });

  it("Surf and the Bicycle have HeartGold's own themes there, on CONTINUE too", () => {
    const { game, played, enter, reload } = player(johtoGame(1));
    const door = game.registries.zones.get('hgss:MAP_ROUTE_30' as Id)!.events.warps[0]!;
    enter('hgss:MAP_ROUTE_30' as Id, door.x, door.z + 1);
    game.world.setPlayerState('cycle');
    expect(reload()).toEqual(['hgss:SEQ_GS_BICYCLE']);
    enter('hgss:MAP_ROUTE_41' as Id, 217, 332, (s) => void (s.playerState = 'surf'));
    expect(played.at(-1)!.seq).toBe('hgss:SEQ_GS_NAMINORI');
    expect(reload()).toEqual(['hgss:SEQ_GS_NAMINORI']);
  });
});
