/**
 * Johto J5 headless (docs/research/johto-expansion.md §4; both ROMs): Route 34, Goldenrod City and Route 35.
 *
 * - `j5-route34`: the friend and the Day Care's couple on Route 34, and Goldenrod's Center.
 * - `j5-plain`: the Radio Tower's quiz and Whitney's Gym: the Plain Badge.
 * - `j5-route35`: the city's SquirtBottle, Bicycle, lift, TMs and Name Rater, and Route 35 to both ends of what is open.
 * - Whitney's levels, the marts' stock, both of Johto's trades, the Day Care's yard, the Bike Shop with a bike, the
 *   Spearow's letter, a boulder before and after the badge.
 * - A search on foot and by Surf, with every tree and boulder gone: no way past the edges, and always a way back.
 * - A J4 save (the expansion at 0.4.0) goes on into J5; every person and sign of the zones J5 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { dexOf, levelledTrainer, type AppView, type Zone } from '@opensinnoh/contracts';
import { createPokemon, type Id } from '@opensinnoh/core';
import { fieldMoveError, type Game } from '@opensinnoh/game';
import { isSurfable, MapGrid } from '@opensinnoh/world';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, savedGame, talkSweep } from '../johto-game.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/** The stubs on J5's path: J1's (see johto-trip.rom.test.ts). */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599', 'cmd:mom_gift_check', 'cmd:mystery_gift', 'cmd:nop_var490'];
/** What J5 opens: Goldenrod without the Game Corner, the Global Terminal, the train and the Tunnel's and Tower's shut floors. */
const ZONES = /^hgss:MAP_(ROUTE_34$|ROUTE_34_DAYCARE|ROUTE_35$|ROUTE_35_GOLDENROD|GOLDENROD($|_(GYM|BIKE|FLOWER|POKECENTER_1F|RADIO_TOWER_[12]F|DEPARTMENT_STORE_[1-6]F|MAGNET_TRAIN_STATION_1F|TUNNEL_1F|TUNNEL_B1F|BILLS|FRIENDSHIP|NORTHEAST|NAME_RATER)))/;
const PLAIN = 'hgss:BADGE_PLAIN' as Id;
const TWO = ['hgss:BADGE_ZEPHYR', 'hgss:BADGE_HIVE'] as Id[];
const TALK = '+1 press a\n+1 release a\n';

type Save = ReturnType<typeof savedGame>;
const at = (save: Save, zone: string, x: number, z: number, facing: 'up' | 'down' | 'left' | 'right'): Save => {
  const s = structuredClone(save);
  s.state.player = { zone: `hgss:MAP_${zone}` as Id, x, z, y: 0, facing };
  delete s.state.partyFollower;
  return s;
};
const mon = (game: Game, species: string) =>
  createPokemon(dexOf(game.registries), { species: `platinum:SPECIES_${species}` as Id, level: 40, pid: 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: 'platinum:ITEM_POKE_BALL' as Id });

describe.skipIf(!JOHTO_ROMS)('Johto J5: Goldenrod and the Plain Badge (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j5-route34.replay', 'j5-plain.replay', 'j5-route35.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, started } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(game.state.badges.includes(PLAIN)).toBe(file !== 'j5-route34.replay');
        if (file === 'j5-plain.replay') expect(started).toContain('hgss:SEQ_GS_VS_GYMREADER');
      }, 900_000);

  it('Whitney stands 5 above the band with her stronger party', () => {
    const { registries } = johtoGame(1);
    const party = (t: string) => levelledTrainer(registries, TWO, registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (t: string) => Math.max(...party(t).map((m) => m.level));
    console.log(`Whitney: ${JSON.stringify(party('LEADER_WHITNEY').map((m) => [m.species, m.level]))}`);
    expect(best('LEADER_WHITNEY')).toBe(54);
    expect(party('LEADER_WHITNEY').length).toBeGreaterThan(2);
    for (const t of ['CAMPER_TODD', 'YOUNGSTER_IAN', 'FIREBREATHER_WALT']) expect(best(t), t).toBe(49);
  });

  it("the Department Store's counters: medicines, balls, X items, vitamins and TMs", async () => {
    const save = savedGame(await playedEnd('j5-plain.replay'));
    // Each zone's clerks, by the object that sells: its first good and how many.
    const shelves: Record<string, string[]> = {};
    const { registries } = johtoGame(1);
    for (const zone of [...registries.zones.values()].filter((z) => /DEPARTMENT_STORE_[2-5]F$/.test(z.id))) {
      const game = johtoGame(1);
      game.load(at(save, zone.id.slice(9), 18, 8, 'down'), 'arrival');
      const idle = savedGame(game);
      for (const o of zone.events.objects.filter((o) => o.label && /SHOP/.test(String(o.sprite)))) {
        game.load(structuredClone(idle));
        game.scripts.start({ label: o.label!, lastTalked: o.localId, source: 'object', zone: zone.id });
        for (let t = 0; t < 2000 && game.app()?.app !== 'mart'; t++) {
          if (t % 8 === 0) game.press('a');
          if (t % 8 === 1) game.release('a');
          game.tick();
        }
        const app = game.app() as Extract<AppView, { app: 'mart' }>;
        expect(app?.app, `${zone.id} ${o.localId}`).toBe('mart');
        (shelves[zone.id.slice(-2)] ??= []).push(`${app.rows[0]!.item} ${app.rows.length}`);
      }
    }
    expect(shelves).toEqual({
      '2F': ['platinum:ITEM_POTION 11', 'platinum:ITEM_POKE_BALL 12'],
      '3F': ['platinum:ITEM_X_SPEED 8'],
      '4F': ['platinum:ITEM_PROTEIN 6'],
      '5F': ['platinum:ITEM_TM70 12'],
    });
  }, 300_000);

  it.each([
    ["Violet's Bellsprout for an Onix", 'VIOLET_BELLSPROUT_ONYX_TRADE_HOUSE', 2, 6, 'BELLSPROUT', 'ONIX'],
    ["Goldenrod's Drowzee for a Machop", 'GOLDENROD_DEPARTMENT_STORE_5F', 2, 7, 'DROWZEE', 'MACHOP'],
  ] as const)("HeartGold's own trade: %s", async (_name, zone, x, z, wanted, given) => {
    const start = await playedEnd('j5-plain.replay');
    const save = at(savedGame(start), zone, x, z, 'up');
    save.state.party[1] = mon(start, wanted);
    const { game } = await playedFrom(save, `until idle\n${TALK}until message 300\nadvance text 600\nuntil yesno 600\n${TALK}until app party 900\n+1 tap slot:1\n+1 tap menu:0\nuntil app none 900\nuntil message 9000\nadvance text 3000\nuntil idle 9000`, 'arrival');
    expect(game.state.party.map((m) => m.species)).toContain(`platinum:SPECIES_${given}`);
    expect(game.state.party.map((m) => m.species)).not.toContain(`platinum:SPECIES_${wanted}`);
  }, 300_000);

  it("the Day Care's yard shows the Pokémon left there", async () => {
    const start = await playedEnd('j5-route34.replay');
    const save = at(savedGame(start), 'ROUTE_34_DAYCARE', 3, 9, 'up');
    save.state.daycare.mons[0] = { mon: mon(start, 'DROWZEE'), steps: 0 };
    const { game } = await playedFrom(save, 'until idle', 'arrival');
    expect(game.world.view().actors.filter((a) => /DROWZEE/.test(a.sprite))).toHaveLength(1);
  }, 300_000);

  it('the Bike Shop: a trainer with a Bicycle keeps the one', async () => {
    const start = await playedEnd('j5-plain.replay');
    const save = at(savedGame(start), 'GOLDENROD_BIKE_SHOP', 8, 7, 'up');
    save.state.bag.key_items!.push({ item: 'platinum:ITEM_BICYCLE' as Id, count: 1 });
    const { game } = await playedFrom(save, `until idle\n${TALK}until message 300\nadvance text 900\nuntil idle 600\n${TALK}until message 300\nadvance text 900\nuntil idle 600`, 'arrival');
    expect(game.state.bag.key_items!.filter((i) => i.item === 'platinum:ITEM_BICYCLE')).toEqual([{ item: 'platinum:ITEM_BICYCLE', count: 1 }]);
  }, 300_000);

  it("the Spearow's letter: from Route 35's gatehouse to the sleeper on Route 31, for TM44", async () => {
    const start = await playedEnd('j5-plain.replay');
    const save = at(savedGame(start), 'ROUTE_35_GOLDENROD_GATEHOUSE', 3, 8, 'left');
    save.state.party.pop();
    const { game: lent } = await playedFrom(save, `until idle\n${TALK}until message 300\nadvance text 600\nuntil yesno 600\n${TALK}until message 600\nadvance text 1200\nuntil idle 900`, 'arrival');
    const slot = lent.state.party.findIndex((m) => m.species === 'platinum:SPECIES_SPEAROW');
    expect(slot).toBeGreaterThan(0);
    const { game: read } = await playedFrom(at(savedGame(lent), 'ROUTE_31', 540, 272, 'up'), `until idle\n${TALK}until message 300\nadvance text 900\nuntil app party 900\n+1 tap slot:${slot}\n+1 tap menu:0\nuntil app none 600\nadvance text 3000\nuntil idle 900`, 'arrival');
    expect(read.state.party.some((m) => m.species === 'platinum:SPECIES_SPEAROW')).toBe(false);
    expect(read.state.bag.tmhms).toContainEqual({ item: 'platinum:ITEM_TM44', count: 1 });
  }, 300_000);

  it('a boulder in Dark Cave moves with the Plain Badge, not before it', async () => {
    const start = await playedEnd('j5-plain.replay');
    const strength = 'platinum:MOVE_STRENGTH' as Id;
    const save = at(savedGame(start), 'DARK_CAVE_ROUTE_31_SIDE', 27, 20, 'right');
    save.state.party[0]!.moves[0] = strength;
    const { game } = await playedFrom(save, `until idle\n${TALK}until message 300\nadvance text 900\nuntil yesno 900\n${TALK}until message 600\nadvance text 1200\nuntil idle 900\n+0 press right\n+20 release right\nuntil idle 300`, 'arrival');
    expect(game.state.objects.find((o) => /ROUTE_31_SIDE$/.test(o.zone) && o.localId === 0)).toMatchObject({ x: 29, z: 20 });
    const without = { ...game.state, badges: game.state.badges.filter((b) => b !== PLAIN) };
    expect(fieldMoveError(game.registries, without, 0, strength)).toBe('badge');
  }, 300_000);

  it('no way past the edges on foot or by Surf, with every tree and boulder gone, and a way back from every place reached', () => {
    const { registries } = johtoGame(1);
    const main = registries.zones.get('hgss:MAP_GOLDENROD' as Id)!.matrix;
    const spaceOf = (z: Zone) => (z.matrix === main ? 'main' : z.id);
    const spaces = new Map<string, ReturnType<typeof load>>();
    const load = (name: string) => {
      const zones = name === 'main' ? [...registries.zones.values()].filter((z) => z.matrix === main) : [registries.zones.get(name as Id)!];
      const edges = new Set(zones.flatMap((z) => z.events.coords.filter((c) => c.label.startsWith('johto:Edge_') && !/Route30|MrPok/.test(c.label)))
        .flatMap((c) => Array.from({ length: c.width * c.length }, (_, i) => `${c.x + (i % c.width)},${c.z + Math.floor(i / c.width)}`)));
      const matrix = registries.matrices.get(zones[0]!.matrix)!;
      const grid = new MapGrid(registries, matrix);
      const zoneAt = (x: number, z: number) => { if (name !== 'main') return name; const cell = grid.cell(x, z); return cell === null ? null : (matrix.zones?.[cell] ?? null); };
      return { grid, edges, zoneAt, warps: new Map(zones.flatMap((z) => z.events.warps).map((w) => [`${w.x},${w.z}`, w])) };
    };
    const space = (name: string) => spaces.get(name) ?? (spaces.set(name, load(name)), spaces.get(name)!);
    const steps = [[0, -1, 'JUMP_NORTH'], [0, 1, 'JUMP_SOUTH'], [-1, 0, 'JUMP_WEST'], [1, 0, 'JUMP_EAST']] as const;
    const next = (tile: string, surf: boolean): string[] => {
      const [name, x, z] = [tile.split('|')[0]!, +tile.split('|')[1]!, +tile.split('|')[2]!];
      const { grid, edges, zoneAt, warps } = space(name);
      const out: string[] = [];
      const warp = warps.get(`${x},${z}`);
      const to = warp && warp.toZone !== 'dynamic' ? registries.zones.get(warp.toZone) : undefined;
      const door = to?.events.warps[warp!.toWarp];
      if (door) out.push(`${spaceOf(to!)}|${door.x}|${door.z}`);
      for (const [dx, dz, jump] of steps) {
        const [nx, nz] = [x + dx, z + dz];
        if (zoneAt(nx, nz) === null) continue;
        const b = grid.behaviour(nx, nz);
        if (b.startsWith('JUMP_')) { if (b === jump) out.push(`${name}|${nx + dx}|${nz + dz}`); continue; }
        if ((grid.blocked(nx, nz) && !warps.has(`${nx},${nz}`)) || edges.has(`${nx},${nz}`) || (!surf && isSurfable(b))) continue;
        out.push(`${name}|${nx}|${nz}`);
      }
      return out;
    };
    const flood = (surf: boolean, ways = (t: string) => next(t, surf)) => {
      const seen = new Set(['main|468|420']);
      for (const tile of seen) for (const n of ways(tile)) seen.add(n);
      return seen;
    };
    const zonesOf = (tiles: Set<string>) => new Set([...tiles].map((t) => { const [name, x, z] = t.split('|'); return String(space(name!).zoneAt(+x!, +z!)); }));
    const foot = flood(false);
    const water = flood(true);
    // Past the edges: Route 36, the National Park, Route 46's side of Dark Cave, and what is shut in the city.
    for (const zones of [zonesOf(foot), zonesOf(water)]) {
      expect([...zones]).toContain('hgss:MAP_ROUTE_35');
      expect([...zones].filter((z) => /ROUTE_(3[6-9]|4\d)$|NATIONAL_PARK|POKEATHLON|ECRUTEAK|GAME_CORNER|GLOBAL_TERMINAL/.test(z))).toEqual([]);
    }
    const back = new Map<string, string[]>();
    for (const tile of foot) for (const n of next(tile, false)) (back.get(n) ?? back.set(n, []).get(n)!).push(tile);
    const home = flood(false, (t) => back.get(t) ?? []);
    expect([...foot].filter((t) => !home.has(t) && !/ELEVATOR/.test(t))).toEqual([]);
    console.log(`J5 walk: ${foot.size} tiles on foot, ${water.size} with Surf`);
  }, 300_000);

  it('a J4 save at the old edge goes on to Route 34', async () => {
    const save = savedGame(await playedEnd('j4-ilex.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.4.0';
    const { game, change } = await playedFrom(save, 'until idle\n+0 press up\nuntil state player.zone "hgss:MAP_ROUTE_34" 600\n+0 release up\nuntil idle', 'arrival');
    expect(change.updated).toEqual(['johto@0.4.0→0.5.0']);
    expect(game.state.player.zone).toBe('hgss:MAP_ROUTE_34');
  }, 600_000);

  it('every person and sign of the zones J5 opens runs to its end, before the badge and after: no throw, no scene stuck', async () => {
    // Whitney is a whole battle before the badge: j5-plain fights her.
    for (const [file, skip] of [['j4-ilex.replay', ['hgss:scr_seq_T25GYM0101_000']], ['j5-route35.replay', []]] as const) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, skip);
      console.log(`J5 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(talked).toBeGreaterThan(100);
      expect(stuck).toEqual([]);
      expect(game.log.report().map((s) => s.key).filter((k) => !STUBS.includes(k))).toEqual([]);
    }
  }, 600_000);
});
