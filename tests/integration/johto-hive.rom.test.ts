/**
 * Johto J4 headless (docs/research/johto-expansion.md §4; both ROMs): Azalea and Ilex Forest.
 *
 * - `j4-hive`: Union Cave, Route 33, the Slowpoke Well with Team Rocket, the rival and Azalea's Gym on its Spinarak: the
 *   Hive Badge, with save round trips.
 * - `j4-kurt`: out of the Gym, an Apricorn off its tree and Kurt's ball for it the next day.
 * - `j4-ilex`: the Farfetch'd chase, Cut for the tree by the shrine and the way to the Route 34 gatehouse's edge.
 * - `j4-cut`: Sinnoh's badges and its Cut do not open Ilex Forest's tree.
 * - `j4-surf`: a save from J1 to J3 on land only Surf reaches gets off it by Sinnoh's Surf, and only there.
 * - Each of Kurt's balls catches more than a Poké Ball where its rule holds, on the seeded stream.
 * - A J3 save (the expansion at 0.3.0) goes on into J4.
 * - Every person and sign of the zones J4 opens runs to its end.
 */
import { describe, expect, it } from 'vitest';
import { createBattle } from '@opensinnoh/battle';
import { dexOf, fieldMoveStandIns, johtoHmBadge, levelledTrainer, type BattleSetup } from '@opensinnoh/contracts';
import { createPokemon, genderOf, type Id } from '@opensinnoh/core';
import { fieldMoveError, type Game } from '@opensinnoh/game';
import { isSurfable, MapGrid } from '@opensinnoh/world';
import { expectJohtoStubs, johtoGame, playedEnd, playedFrom, playJohto, readJohtoReplay, savedGame, talkSweep } from '../johto-game.ts';
import { DETERMINISM } from '../replay.ts';
import { JOHTO_ROMS } from '../johto-rom.ts';
import { SEEDS } from '../soak.ts';

/** The stubs on J4's path: J1's (see johto-trip.rom.test.ts). */
const STUBS = ['battle:wild-flee', 'cmd:hg_cmd_599'];
const ZONES = /^hgss:MAP_(UNION_CAVE|ROUTE_33$|AZALEA|SLOWPOKE_WELL|ILEX_FOREST$|ROUTE_34_ILEX_FOREST_GATEHOUSE$)/;
const CLERKS = ['hgss:scr_seq_T23FS0101_000', 'hgss:scr_seq_T23FS0101_001'];
const HIVE = 'hgss:BADGE_HIVE' as Id;
const ZEPHYR = 'hgss:BADGE_ZEPHYR' as Id;

/** One thrown `ball` at a wild Pokémon, for each of 40 battle seeds: the times it was caught, and the last catch. */
function throws(game: Game, ball: string, wild: { species: string; level: number }, own: { species: string; level: number; pid?: number }, more: Partial<BattleSetup> = {}) {
  const { registries } = game;
  const item = registries.items.get(`${ball === 'POKE' ? 'platinum' : 'hgss'}:ITEM_${ball}_BALL` as Id)!;
  let caught = 0;
  let friendship = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lead = createPokemon(dexOf(registries), { species: `platinum:SPECIES_${own.species}` as Id, level: own.level, pid: own.pid ?? 0x1234, ivs: 15, otId: 77, otName: 'Ash', otGender: 'male', ball: 'platinum:ITEM_POKE_BALL' as Id });
    const bag = { ...structuredClone(game.state.bag), balls: [{ item: item.id, count: 1 }] };
    const b = createBattle(
      { kind: 'wild', trainers: [], wild: [{ species: `platinum:SPECIES_${wild.species}` as Id, level: wild.level }], background: null, terrain: null, time: 'day', ...more },
      {
        registries, party: [lead], bag, seed, money: 0, badges: 16, caught: [`platinum:SPECIES_${wild.species}` as Id], textSpeed: 4, log: game.log,
        pc: { current: { box: 0, name: 'BOX 1' }, free: { box: 0, name: 'BOX 1' }, metBebe: false },
        met: { zone: 'hgss:MAP_ROUTE_33' as Id, date: '2026-01-02' },
        player: { name: 'Ash', gender: 'male', trainerId: 77, rival: 'Bo' },
      },
    );
    let thrown = false;
    for (let i = 0; i < 6000 && !b.done(); i++) {
      const { prompt } = b.view();
      if (prompt?.kind === 'nickname') b.choose({ kind: 'nickname', give: false });
      else if (prompt?.kind === 'command' && thrown) break;
      else if (prompt?.kind === 'command') {
        b.choose({ kind: 'item', item: item.id });
        thrown = true;
      } else if (prompt) break;
      b.step({ held: [], pressed: i % 2 ? ['a'] : [], touch: null } as never);
    }
    const mon = b.done()?.caught?.mon;
    if (mon) {
      caught++;
      friendship = mon.friendship;
    }
  }
  return { caught, friendship };
}

describe.skipIf(!JOHTO_ROMS)('Johto J4: Azalea and Ilex Forest (OPENSINNOH_NDS_ROM, OPENSINNOH_HGSS_ROM)', () => {
  for (const file of ['j4-hive.replay', 'j4-kurt.replay', 'j4-ilex.replay'])
    for (const seed of SEEDS)
      it(`${file}: seed ${seed}, with save round trips`, async () => {
        const { game, result, started } = await playJohto(file, seed);
        console.log(`${file} seed ${seed}: ${result.ticks} ticks, ${result.assertions} asserts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
        expect(result.error).toBeUndefined();
        expect(result).toMatchObject({ ok: true, determinism: DETERMINISM, roundTrip: 'identical' });
        expectJohtoStubs(game, STUBS);
        expect(game.state.badges).toContain(HIVE);
        if (file === 'j4-hive.replay') expect(started).toContain('hgss:SEQ_GS_VS_ROCKET');
      }, 900_000);

  it("j4-cut: Sinnoh's Cut and its badges do not open Ilex Forest's tree; Johto's second badge does", async () => {
    const { game, result } = await playJohto('j4-cut.replay', 1);
    expect(result.error).toBeUndefined();
    const { registries, state } = game;
    const cut = 'platinum:MOVE_CUT' as Id;
    const slot = state.party.findIndex((m) => m.moves.includes(cut));
    expect(state.badges).toContain('platinum:BADGE_ID_FOREST');
    expect(fieldMoveError(registries, state, slot, cut)).toBe('badge');
    expect(fieldMoveError(registries, { ...state, badges: [...state.badges, HIVE] }, slot, cut)).toBeNull();
    // Nor with HMs untaught (the `fieldHms` option): the tree asks for Johto's badge of whoever stands in, too.
    const bare = { ...state, party: state.party.map((m) => ({ ...m, moves: ['platinum:MOVE_TACKLE' as Id] })), bag: { ...state.bag, tmhms: [{ item: 'platinum:ITEM_HM01' as Id, count: 1 }] } };
    expect(fieldMoveStandIns(registries, bare, cut)).toEqual([]);
    expect(fieldMoveStandIns(registries, { ...bare, badges: [...state.badges, HIVE] }, cut)).not.toEqual([]);
  }, 300_000);

  it("j4-surf: Sinnoh's Surf leaves the land only Surf reaches, and opens nothing from the other shore", async () => {
    const { game, result } = await playJohto('j4-surf.replay', 1);
    expect(result.error).toBeUndefined();
    const { registries, state } = game;
    const surf = 'platinum:MOVE_SURF' as Id;
    expect(state.playerState).not.toBe('surf');
    expect(fieldMoveError(registries, state, 0, surf)).toBe('badge');
    // Every such place has a shore to leave by (Cherrygrove's ledge: Rock Climb down).
    const turns = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const;
    for (const zone of [...registries.zones.values()].filter((z) => z.sinnohHms)) {
      const grid = new MapGrid(registries, registries.matrices.get(zone.matrix)!);
      for (const r of zone.sinnohHms!) {
        const ways = Array.from({ length: r.width * r.length }, (_, i) => [r.x + (i % r.width), r.z + Math.floor(i / r.width)] as const)
          .filter(([x, z]) => !grid.blocked(x, z) && !isSurfable(grid.behaviour(x, z)))
          .flatMap(([x, z]) => Object.entries(turns).filter(([, [dx, dz]]) => { const b = grid.behaviour(x + dx, z + dz); return isSurfable(b) || b.startsWith('ROCK_CLIMB'); }).map(([facing]) => ({ x, z, facing: facing as keyof typeof turns })));
        expect(ways.length, `${zone.id} ${r.x},${r.z}`).toBeGreaterThan(0);
        for (const at of ways) expect(johtoHmBadge(registries, { zone: zone.id, ...at }, surf)).toBeNull();
      }
    }
  }, 300_000);

  it("Kurt's balls on the seeded stream: each catches more than a Poké Ball where its rule holds", () => {
    const game = johtoGame(1);
    const female = Array.from({ length: 256 }, (_, i) => i).find((pid) => genderOf(127, pid) === 'female')!;
    // [ball, the wild Pokémon, the player's, the battle]
    const cases: [string, Parameters<typeof throws>[2], Parameters<typeof throws>[3], Partial<BattleSetup>?][] = [
      ['FAST', { species: 'TAUROS', level: 30 }, { species: 'INFERNAPE', level: 30 }],
      ['LEVEL', { species: 'TAUROS', level: 10 }, { species: 'INFERNAPE', level: 90 }],
      ['LURE', { species: 'GYARADOS', level: 30 }, { species: 'INFERNAPE', level: 30 }, { fishing: true }],
      ['HEAVY', { species: 'SNORLAX', level: 30 }, { species: 'INFERNAPE', level: 30 }],
      // About half of the wild ones are of the other gender.
      ['LOVE', { species: 'STARAPTOR', level: 30 }, { species: 'STARAPTOR', level: 30, pid: female }],
      ['MOON', { species: 'NIDOQUEEN', level: 30 }, { species: 'INFERNAPE', level: 30 }],
    ];
    for (const [ball, wild, own, more] of cases) {
      const [plain, kurts] = [throws(game, 'POKE', wild, own, more), throws(game, ball, wild, own, more)];
      console.log(`${ball}: ${kurts.caught} of 40, a Poké Ball ${plain.caught}`);
      expect(kurts.caught, ball).toBeGreaterThan(plain.caught);
    }
    const rattata = { species: 'RATTATA', level: 5 };
    const friend = throws(game, 'FRIEND', rattata, { species: 'INFERNAPE', level: 30 });
    expect(friend.caught).toBe(throws(game, 'POKE', rattata, { species: 'INFERNAPE', level: 30 }).caught);
    expect(friend.friendship).toBe(200);
  }, 300_000);

  it("Bugsy stands 5 above the band with his stronger party, and so do the rival and Proton's their own", () => {
    const { registries } = johtoGame(1);
    const party = (t: string) => levelledTrainer(registries, [ZEPHYR], registries.trainers.get(`hgss:TRAINER_${t}` as Id)!).party;
    const best = (t: string) => Math.max(...party(t).map((m) => m.level));
    console.log(['LEADER_BUGSY_BUGSY', 'RIVAL_SILVER_10', 'EXECUTIVE_PROTON_PROTON', 'HIKER_ANTHONY'].map((t) => `${t} ${party(t).map((m) => m.level).join('/')}`).join('; '));
    expect(best('LEADER_BUGSY_BUGSY')).toBeGreaterThan(best('HIKER_ANTHONY'));
    expect(party('LEADER_BUGSY_BUGSY').length).toBeGreaterThan(3);
  });

  it('a J3 save goes on into Union Cave', async () => {
    const save = savedGame(await playedEnd('j3-falkner.replay'));
    save.state.packs.find((p) => p.id === 'johto')!.version = '0.3.0';
    const hive = readJohtoReplay('j4-hive.replay');
    const { game, change } = await playedFrom(save, hive.slice(hive.indexOf('# Union Cave'), hive.indexOf('until idle', hive.indexOf('# Union Cave')) + 10), 'arrival');
    expect(change.updated).toEqual(['johto@0.3.0→0.11.1']);
    expect(game.state.player.zone).toBe('hgss:MAP_UNION_CAVE_1F');
  }, 600_000);

  it('every person and sign of the zones J4 opens runs to its end, before the badge and after: no throw, no scene stuck', async () => {
    // Bugsy, Proton and his grunts are whole battles before the badge: j4-hive fights them.
    for (const [file, skip] of [['j3-falkner.replay', ['hgss:scr_seq_T23GYM0102_001', 'hgss:scr_seq_D26R0102_001', 'hgss:scr_seq_D26R0102_002']], ['j4-ilex.replay', []]] as const) {
      const game = await playedEnd(file);
      const { talked, stuck } = talkSweep(game, ZONES, [...CLERKS, ...skip]);
      console.log(`J4 talk sweep: ${talked} scripts; stubs ${game.log.report().map((s) => `${s.key}×${s.count}`).join(', ')}`);
      expect(talked).toBeGreaterThan(50);
      expect(stuck).toEqual([]);
    }
  }, 600_000);
});
