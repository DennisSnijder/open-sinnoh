/** Cartridge saves our own writer makes (tests/fixtures/cart-save.ts), brought over into the fixture pack dressed as Platinum. */
import { describe, expect, it } from 'vitest';
import type { GameState } from '@opensinnoh/contracts';
import { blankFlash, CartWriter, dsv, otherGame, Part, partyMon, type CartMon } from '../../../tests/fixtures/cart-save.ts';
import { base, check, id, registries } from '../../../tests/fixtures/cart-pack.ts';
import { CartSaveError, crc16, SAVE_SIZE } from './file.ts';
import { exportCartSave, importCartSave } from './index.ts';

const BADGES = ['COAL', 'FOREST', 'COBBLE', 'FEN', 'RELIC', 'MINE', 'ICICLE', 'BEACON'];

const bring = (file: Uint8Array) => {
  const result = importCartSave(file, registries, base());
  check(result.state);
  return result;
};
/** A save standing in the town. */
const writer = (name?: string) => new CartWriter(name).location(0, { map: 2, x: 40, z: 16, facing: 2 });
const codeOf = (file: Uint8Array): string => {
  try {
    importCartSave(file, registries, base());
  } catch (e) {
    if (e instanceof CartSaveError) return e.code;
    throw e;
  }
  return 'accepted';
};

const MON: CartMon = {
  species: 2, pid: 0x12345678, otId: 0xabcd1234, item: 2, exp: 1000, friendship: 200, ability: 2, markings: 0b100101, evs: [1, 2, 3, 4, 5, 6], ivs: [31, 1, 2, 30, 4, 5], condition: [10, 20, 30, 40, 50, 60],
  moves: [[1, 7, 2], [4, 3, 0]], nickname: 'Zündi', fateful: true, ribbons: { sinnoh: 0b11 }, otName: 'Mira', otFemale: true, met: { place: 9, level: 7, date: [8, 12, 24] }, pokerus: 0x31, ball: 7,
  level: 10, hp: 9, stats: [31, 12, 13, 14, 15, 16], status: 0x10,
};

describe('a cartridge save', () => {
  it('uses the CRC-16 of the DS (check value of CCITT-FALSE)', () => {
    expect(crc16(new TextEncoder().encode('123456789'))).toBe(0x29b1);
  });

  it('brings over the trainer', () => {
    const w = writer('Lucas').player({ id: 0x1234abcd, money: 45678, female: true, badges: 0b101, appearance: 3, coins: 321, time: [12, 34, 56], options: 0b0_00101_01_1_1_01_0010 });
    const { state, summary } = bring(w.file());
    expect(state).toMatchObject({
      names: { player: 'Lucas', rival: 'Bo' }, gender: 'female', trainerId: 0x1234abcd, money: 45678, coins: 321, appearance: 3, playTime: { hours: 12, minutes: 34, seconds: 56 },
      options: { sound: 1, battleScene: 1, battleStyle: 1, buttonMode: 1, frame: 5 }, player: { zone: id('TOWN'), x: 40, z: 16, facing: 'left' }, startDate: '2009-06-01', playerState: 'walk',
      gameTime: { now: { date: '2009-06-02', hour: 14, minute: 30, second: 15 } },
    });
    expect(state.badges.map((b) => b.replace(/.*BADGE_ID_|^platinum:|BADGE_?/g, ''))).toEqual([BADGES[0], BADGES[2]]);
    expect(summary).toMatchObject({ name: 'Lucas', gender: 'female', badges: 2, playTime: { hours: 12 }, party: [], boxed: 0, zone: id('TOWN') });
  });

  it('reads a save whatever language it names for its trainer: the game never asks', () => {
    for (const language of [0, 1, 3, 5, 6, 200]) {
      const w = writer('Lucas').player({ language });
      expect([codeOf(w.file()), bring(w.file()).state.names.player]).toEqual(['accepted', 'Lucas']);
    }
  });

  it('reads a save from before the first Pokémon', () => {
    expect(bring(writer('Lucas').file()).state).toMatchObject({ names: { player: 'Lucas' }, party: [] });
  });

  it('brings over every flag and var by its number', () => {
    const { state } = bring(writer().flag(100).flag(2501).flag(2911).flag(1).var(0x4080, 65535).var(0x411f, 1).var(0x4000, 7).file());
    expect(state.flags).toEqual({ [id('FLAG_STORY')]: true, [id('FLAG_HAS_PARTNER')]: true, [id('FLAG_LAST')]: true, [id('FLAG_MAP_LOCAL_0')]: true });
    expect(state.vars).toEqual({ [id('VAR_STORY')]: 65535, [id('VAR_LAST')]: 1, [id('VAR_MAP_LOCAL_0')]: 7 });
    expect(state.hasPartner).toBe(true);
  });

  it('counts a flag or an item these records do not have', () => {
    const { state, dropped } = bring(writer().flag(77).pocket(0, [[1, 5], [400, 1]]).file());
    expect(state.flags).toEqual({});
    expect(state.bag.items).toEqual([{ item: id('ITEM_LAMP_OIL'), count: 5 }]);
    expect(dropped).toContainEqual({ code: 'unknown', count: 2 });
  });

  it('brings over the bag, a pocket at a time', () => {
    const { state } = bring(writer().pocket(0, [[1, 999]]).pocket(660, [[4, 1], [17, 1]]).pocket(860, [[6, 2]]).pocket(1260, [[18, 3]]).pocket(1308, [[2, 4]]).pocket(1724, [[3, 5]]).pocket(1784, [[9, 6]]).file());
    expect(Object.fromEntries(Object.entries(state.bag).map(([k, v]) => [k, v.map((s) => `${s.item.slice(14)} ${s.count}`)]))).toEqual({
      items: ['LAMP_OIL 999'], medicine: ['TONIC 4'], balls: ['CAPTURE_ORB 5'], tmhms: ['LESSON_DIG 2'], berries: [], mail: ['LEAF_LETTER 3'], battle_items: ['SPARK_CHARM 6'], key_items: ['TOWN_GUIDE 1', 'TRAIL_BIKE 1'],
    });
  });

  it('brings over a party Pokémon with all it has', () => {
    const { state } = bring(writer().party([MON]).file());
    // What the file says beside that has its own test (export.test.ts).
    expect(state.party.map((m) => ({ ...m, cartridge: undefined }))).toEqual([{
      species: id('SPECIES_EMBERKIT'), form: 0, nickname: 'Zündi', isEgg: false, pid: 0x12345678, otId: 0xabcd1234, otName: 'Mira', otGender: 'female', language: 2, level: 10, exp: 1000,
      ivs: { hp: 31, attack: 1, defense: 2, speed: 30, spAttack: 4, spDefense: 5 }, evs: { hp: 1, attack: 2, defense: 3, speed: 4, spAttack: 5, spDefense: 6 }, ability: id('ABILITY_KINDLE'),
      moves: [id('MOVE_BOP'), id('MOVE_EMBER_FLICK')], pp: [7, 3], ppUps: [2, 0], heldItem: id('ITEM_TONIC'), stats: { hp: 31, attack: 12, defense: 13, speed: 14, spAttack: 15, spDefense: 16 }, hp: 9, status: 'burn',
      friendship: 200, pokerus: 0x31, ball: id('ITEM_BONUS_ORB'), met: { zone: null, level: 7, date: '2008-12-24' }, markings: 0b100101, ribbons: state.party[0]!.ribbons, fatefulEncounter: true,
      condition: { cool: 10, beauty: 20, cute: 30, smart: 40, tough: 50, sheen: 60 },
    }]);
    expect(state.party[0]!.ribbons).toHaveLength(2);
  });

  it('opens each of the 24 block orders', () => {
    const w = writer();
    for (let i = 0; i < 24; i++) w.box(1, i, { ...MON, pid: i * 0x2000 + 7, exp: 125 + i });
    const { state, summary } = bring(w.file());
    const mons = state.boxes[1]!.slots.slice(0, 24);
    expect(mons.map((m) => [m!.pid, m!.exp, m!.otName, m!.nickname])).toEqual(Array.from({ length: 24 }, (_, i) => [i * 0x2000 + 7, 125 + i, 'Mira', 'Zündi']));
    expect(summary.boxed).toBe(24);
    // A box keeps no level or stats: worked out again, with full HP.
    expect(mons[0]).toMatchObject({ level: 5, status: 'none' });
    expect(mons[0]!.hp).toBe(mons[0]!.stats.hp);
  });

  it('brings over boxes, an Egg, and says what a damaged Pokémon is', () => {
    const w = writer().box(0, 3, { ...MON, egg: true, eggMet: { place: 9, date: [9, 1, 2] }, met: { place: 0, level: 0, date: [0, 0, 0] } });
    w.box(0, 4, MON).box(0, 5, { ...MON, species: 495 });
    w.storage.u8(4 + 4 * 136 + 40, w.storage.bytes[4 + 4 * 136 + 40]! ^ 1);
    // Written as zeros, as some tools leave a slot.
    w.storage.put(4 + 6 * 136, new Uint8Array(136));
    const { state, dropped } = bring(w.file());
    expect(state.boxes[0]!.slots.flatMap((m, i) => (m ? [[i, m.isEgg, m.met]] : []))).toEqual([[3, true, { zone: null, level: 0, date: '2009-01-02' }]]);
    expect(dropped).toContainEqual({ code: 'badEggs', count: 2 });
    expect(state.boxes.map((b) => b.wallpaper)).toEqual([0, 1, 2, 3]);
  });

  it('brings over Pokémon of other languages, games and events', () => {
    const w = writer();
    const guests: CartMon[] = [
      // Japanese, and Korean from HeartGold: a place only the newer field has.
      { ...MON, language: 1, nickname: 'ピカチュウ', otName: 'サトシ' },
      { ...MON, language: 8, nickname: '피카츄', otName: '골드', met: { place: 3002, level: 5, platinumPlace: 126 } },
      // Out of Pal Park, by link trade, and from an event.
      { ...MON, met: { place: 55, level: 30 } },
      { ...MON, met: { place: 2002, level: 1 } },
      { ...MON, met: { place: 3030, level: 50 } },
    ];
    guests.forEach((m, i) => w.box(0, i, m));
    const { state, dropped } = bring(w.file());
    expect(state.boxes[0]!.slots.slice(0, 5).map((m) => [m!.language, m!.nickname, m!.otName, m!.met.level, m!.fatefulEncounter])).toEqual([
      [1, 'ピカチュウ', 'サトシ', 7, true],
      [8, '피카츄', '골드', 5, true],
      [2, 'Zündi', 'Mira', 30, true],
      [2, 'Zündi', 'Mira', 1, true],
      [2, 'Zündi', 'Mira', 50, true],
    ]);
    // These records name none of the places.
    expect(dropped).toEqual([{ code: 'metPlaces', count: 5 }, { code: 'link', count: 1 }]);
  });

  it('brings over the Pokédex: seen, caught, the genders in the order seen', () => {
    const w = writer();
    const dex = 0x1328;
    // Seen 1, 2, 3; caught 2 (and 5, not seen: the game does not count it). 2 seen first female, then male; 1 female only.
    w.general.u8(dex + 68, 0b111).u8(dex + 4, 0b10010).u8(dex + 132, 0b011).u8(dex + 196, 0b001).u8(dex + 792, 0, 0, 1, 1);
    const { pokedex } = bring(w.file()).state;
    expect(pokedex).toMatchObject({ obtained: true, national: true, seen: [id('SPECIES_MOSSLET'), id('SPECIES_EMBERKIT'), id('SPECIES_DRIPLING')], caught: [id('SPECIES_EMBERKIT')] });
    expect(pokedex.forms[id('SPECIES_EMBERKIT')]).toEqual([{ form: 0, gender: 'female' }, { form: 0, gender: 'male' }]);
    expect(pokedex.forms[id('SPECIES_MOSSLET')]).toEqual([{ form: 0, gender: 'female' }]);
  });

  it('brings over the game records, encrypted on the cartridge', () => {
    const { records } = bring(writer().records({ 0: 123456, 1: 777, 19: 3, 21: 2, 22: 1, 24: 4, 80: 9 }).file()).state;
    expect(records).toMatchObject({ score: 777, linkTrades: 7, linkBattleWins: 2, linkBattleLosses: 1, timesLinked: 7 });
    expect(records.counts).toEqual({ '0': 123456, '19': 3, '21': 2, '22': 1, '24': 4, '80': 9 });
  });

  it('brings over the Hall of Fame, the oldest entry first, from its own block', () => {
    const w = writer();
    // 31 clears: the ring of 30 wrapped, so entry 0 holds the last and 1 is the oldest kept.
    const fame = (w.fame = new Part(0x2ab0)).u32(10920, 1, 31);
    for (let i = 0; i < 30; i++) {
      const at = i * 364;
      fame.u16(at, 2).u8(at + 2, 50 + (i % 40), 0).u32(at + 4, i, 77).text(at + 12, i === 1 ? 'Moos' : 'MON', 11).text(at + 34, 'Ari', 8).u16(at + 50, 1, 4, 0, 0).u16(at + 360, 9).u8(at + 362, 6, i + 1);
    }
    const { total, entries } = bring(w.file()).state.hallOfFame;
    expect([total, entries.length]).toEqual([31, 30]);
    expect([entries[0]!.party[0]!.pid, entries[29]!.party[0]!.pid]).toEqual([1, 0]);
    expect(entries[0]).toEqual({ date: '2009-06-02', party: [{ species: id('SPECIES_EMBERKIT'), form: 0, level: 51, pid: 1, otId: 77, nickname: 'Moos', otName: 'Ari', moves: [id('MOVE_BOP'), id('MOVE_EMBER_FLICK')] }] });
  });

  it('brings over the Frontier: records by facility and type, the Hall ranks two to a byte', () => {
    const w = writer();
    const f = 0x68e0;
    const stat = (i: number, ...v: number[]) => w.general.u16(f + i * 2, ...v);
    stat(0, 21, 7); // Tower, single
    stat(10 + 8 + 4, 14, 3, 5, 1); // Factory, double, open level
    stat(34 + 12, 9, 8, 2, 0x31); // Hall, double: current, latest, species, Normal 1 and Fighting 3
    stat(70, 40, 2, 100, 30, 250, 2, 0, 3); // Castle, single
    stat(98, 6, 5); // Arcade, multi
    w.general.u16(f + 2388, 123).u8(f + 5656, 0b100).u8(f + 5665, 1);
    const { state, dropped } = bring(w.file());
    const v = state.frontier!;
    expect([v.bp, v.towerStreaks![0], v.factory!.streaks[5], v.factory!.active.indexOf(true)]).toEqual([123, { record: 21, latest: 7 }, { record: 14, latest: 3, recordTrades: 5, latestTrades: 1 }, 2]);
    expect([v.hall!.streaks[1], v.hall!.ranks[1]!.slice(0, 3)]).toEqual([{ current: 9, latest: 8, species: id('SPECIES_EMBERKIT') }, [1, 3, 0]]);
    expect([v.castle!.streaks[0], v.castle!.ranks[0], v.castle!.heardIntro]).toEqual([{ record: 40, latest: 2, cp: 100, spentCp: 30, recordCp: 250 }, [2, 1, 3], true]);
    expect(v.arcade!.streaks[2]).toEqual({ record: 6, latest: 5 });
    expect(dropped).toContainEqual({ code: 'hallRecords', count: 1 });
  });

  it('brings over roamers, swarms, honey trees and the Trophy Garden', () => {
    const w = writer();
    const e = 0x7f24;
    w.general.u32(e, 11, 22).u16(e + 12, 3).u8(e + 16, 4).u32(e + 20 + 4 * 8, 700).u8(e + 24 + 4 * 8, 5, 1, 2, 3).u16(e + 188, 2, 40).u32(e + 200, 2, 1).u8(e + 334, 1, 90, 25);
    w.general.u32(e + 208, 6, 31 + (4 << 25), 0xabc).u16(e + 220, 4, 33).u8(e + 224, 50, 0x40, 1).u8(e + 328, 12);
    const { state } = bring(w.file());
    expect(state.encounters).toMatchObject({ lastHoneyTree: 4, radarCharge: 25, swarms: true, trophyGarden: [3, null], radarRecords: [{ species: id('SPECIES_EMBERKIT'), count: 40 }, {}, {}] });
    expect(state.encounters!.honeyTrees[4]).toEqual({ minutes: 700, slot: 5, table: 1, group: 2, shakes: 3 });
    expect(state.gameTime).toMatchObject({ marshDaily: 11, swarmDaily: 22 });
    expect(state.repel).toBe(90);
    expect(state.roamers).toMatchObject({ current: id('TOWN'), previous: id('ROOM'), routes: [12, 0, 0, 0, 0, 0] });
    expect(state.roamers.slots[0]).toEqual({ species: id('SPECIES_SKYLET'), level: 50, pid: 0xabc, ivs: { hp: 31, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 4 }, hp: 33, status: 'paralysis' });
  });

  it('brings over the Underground: the base with its goods, spheres, traps and buried things', () => {
    const w = writer();
    const u = 0x3c60;
    w.general.u8(u, 12, 13, 5).u8(u + 45, 3, 4).u32(u + 96, 6, 7, 8).u16(u + 140, 0x123, 0x45).u8(u + 144, 3, 1).u32(u + 148, 0x51f0);
    // Tiles: x's low byte, the high nibbles, z's low byte.
    w.general.u8(u + 1292, 9).u8(u + 1308, 0x23, 0x11, 0x45).u8(u + 335, 0x23, 0x11, 0xa5).u8(u + 271, 4).u8(u + 1672, 0x01, 0x10, 0x02).u8(u + 1372, 2).u8(u + 1572, 5).u8(u + 527, 0x05, 0x01, 0x06).u8(u + 2064, 5, 6).u8(u + 2264, 3).u8(u + 2304, 7).u8(u + 2344, 12).u8(u + 2384, 2).u8(u + 2424, 30).u8(u + 2464, 1).u8(u + 2479, 44, 0x10);
    const g = bring(w.file()).state.underground!;
    expect(g).toMatchObject({ seed: 0x51f0, respawn: false, mined: true, steps: 44, goodsPc: [5, 6], traps: [3], goods: [7], treasures: [12], spheres: [{ type: 2, size: 30 }], placedTraps: [{ trap: 9, x: 0x123, z: 0x145 }], records: { spheresDug: 6, fossilsDug: 7, otherDug: 8 } });
    expect([g.spawnedTraps[0], g.buried, g.spots]).toEqual([{ trap: 4, x: 0x123, z: 0x1a5 }, [{ type: 2, size: 5, growth: 0, x: 0x01, z: 0x102 }], [{ x: 0x105, z: 0x06 }]]);
    expect(g.base).toMatchObject({ entrance: { x: 0x123, z: 0x45, dir: 'right' } });
    expect([g.base!.goods[0], g.base!.boulders[0]]).toEqual([{ good: 5, x: 12, z: 13, slot: 0 }, { x: 3, z: 4 }]);
  });

  it('brings over the journal, Poffins, Seals, accessories and the Pokétch', () => {
    const w = writer();
    w.general.u32(0x5720, (9 | (6 << 7) | (2 << 11) | (3 << 14) | (2 << 19)) >>> 0, 12 | (500 << 16)).u8(0x5720 + 20, 1, 0b01000100).u16(0x5720 + 22, 2, 1 | (3 << 1), 1);
    w.general.u8(0x52e8, 3, 10, 0, 0, 0, 5, 17).u8(0x6374, 4, 50, 60).u8(0x6374 + 288 + 3, 9);
    w.general.u32(0x4644 + 2036, 0x30).u32(0x4644 + 2068, 0b10).u8(0x4644 + 2076, 1, 0);
    w.general.u8(0x1160, 0b101 | (3 << 3), 2, 1, 1, 1).u32(0x1160 + 36, 99).u16(0x1160 + 40, 1 | (7 << 1) | (30 << 6)).u8(0x1160 + 42, 0xab).u32(0x1160 + 164, 0b1010).u16(0x1160 + 184, 2);
    const { journal, poffins, sealCase, fashionCase, poketch } = bring(w.file()).state;
    expect(journal).toEqual([{ date: { year: 9, month: 6, weekday: 2, day: 3 }, zone: id('TOWN'), events: [{ type: 12, trainer: 0, value: 500 }], mon: { result: 'caught', variant: 0, timeOfDay: 1, gender: 1, species: id('SPECIES_EMBERKIT') }, trainer: { trainer: id('TRAINER_TWINS'), zone: id('ROOM') } }]);
    expect(poffins).toEqual([{ type: 3, flavors: [10, 0, 0, 0, 5], smoothness: 17 }]);
    expect([sealCase.capsules[0], sealCase.counts[3]]).toEqual([[{ seal: 4, x: 50, y: 60 }], 9]);
    expect([fashionCase.accessories[1], fashionCase.accessories[62], fashionCase.backdrops]).toEqual([3, 1, [1, 0]]);
    expect(poketch).toMatchObject({ enabled: true, color: 3, steps: 99, alarm: { on: true, hour: 7, minute: 30 }, calendar: { month: 6, marks: 0b1010 }, history: [{ species: id('SPECIES_EMBERKIT'), form: 0 }] });
    expect([poketch.apps.length, poketch.current, poketch.dotArt?.slice(0, 2)]).toEqual([2, poketch.apps[1], 'ab']);
  });

  it('says what has no place here, with how many', () => {
    const w = writer().party([{ ...MON, met: { place: 0, level: 5, platinumPlace: 2001 }, eggMet: { place: 2000, date: [9, 1, 1] } }]);
    w.general.u16(0x8080 + 236, 1).put(0xc7f0, partyMon(MON)).u8(0xb4c0 + 2336 + 856, 1).u32(0x4644, 0x2345, 0).u32(0x4644 + 1276, 0x2345).u32(0x4644 + 116, 0x1234).u8(0x8180 + 204, 3).u32(0x64ec, 1);
    expect(Object.fromEntries(bring(w.file()).dropped.map((d) => [d.code, d.count]))).toEqual({ metPlaces: 1, gts: 1, palPark: 1, wonderCards: 1, photos: 2, chatot: 1, tv: 1, link: 1 });
  });

  it('always says what other players left stays behind, and more only when there is more', () => {
    expect(bring(writer().file()).dropped).toEqual([{ code: 'link', count: 1 }]);
  });
});

describe('which copy', () => {
  const [old, last] = [writer('Alt'), writer('Neu')];
  const name = (file: Uint8Array) => {
    const { state, dropped } = bring(file);
    return [state.names.player, dropped.some((d) => d.code === 'copy')];
  };

  it('is the newer one, wherever it lies', () => {
    expect(name(last.into(old.into(blankFlash(), 0, 8), 1, 9))).toEqual(['Neu', false]);
    expect(name(last.into(old.into(blankFlash(), 1, 8), 0, 9))).toEqual(['Neu', false]);
    // The counter wraps.
    expect(name(last.into(old.into(blankFlash(), 1, 0xffffffff), 0, 0))).toEqual(['Neu', false]);
  });

  it('is the only one of a cartridge saved on once', () => {
    expect(name(last.into(blankFlash(), 0, 1))).toEqual(['Neu', false]);
    expect(name(last.into(new Uint8Array(SAVE_SIZE), 0, 1))).toEqual(['Neu', false]);
  });

  it('is the older one when the newer is damaged, and says so', () => {
    const file = last.into(old.into(blankFlash(), 0, 8), 1, 9);
    file[0x40000 + 0x100]! ^= 1;
    expect(name(file)).toEqual(['Alt', true]);
  });

  it('has the footer of 0xff the first save leaves on flash of 0: never written, not damaged', () => {
    const file = new Uint8Array(SAVE_SIZE);
    for (const end of [0xcf2c, 0xcf2c + 0x121e4]) file.fill(0xff, 0x40000 + end - 20, 0x40000 + end);
    expect(name(last.into(file, 0, 1))).toEqual(['Neu', false]);
  });

  it('is the pair the game makes do with when no two blocks are of one save, and says the boxes may differ', () => {
    // A box name tells whose boxes they are.
    for (const [w, box] of [[old, 'ALT'], [last, 'NEU']] as const) w.storage.text(73444, box, 9);
    const read = (file: Uint8Array) => {
      const { state, dropped } = bring(file);
      return [state.names.player, state.boxes[0]!.name, ...dropped.map((d) => d.code)];
    };
    const damage = (file: Uint8Array, at: number) => {
      file[at + 0x100]! ^= 1;
      return file;
    };
    // Save 8, save 9, a quick save over save 8's general block; then save 9's boxes damaged: the older general block, save 8's boxes.
    expect(read(damage(last.into(old.into(old.into(blankFlash(), 0, 8), 1, 9), 0, 9, { writes: 10, only: 'general' }), 0x40000 + 0xcf2c))).toEqual(['Alt', 'ALT', 'mixedCopies', 'link']);
    // One whole block of each kind, of different saves.
    expect(read(damage(damage(last.into(old.into(blankFlash(), 0, 8), 1, 9), 0), 0x40000 + 0xcf2c))).toEqual(['Neu', 'ALT', 'mixedCopies', 'link']);
    // One general block and two storage blocks of other saves: the game gives up.
    const lost = last.into(old.into(blankFlash(), 0, 8), 1, 9, { only: 'storage' });
    last.into(lost, 0, 7, { only: 'general' });
    expect(codeOf(lost)).toBe('damaged');
  });

  it('is of one save when the last was cut off between its blocks', () => {
    // Power lost after the general block: the storage of save 9 was never written.
    const file = last.into(old.into(old.into(blankFlash(), 1, 7), 0, 8), 1, 9, { only: 'general' });
    expect(name(file)).toEqual(['Alt', true]);
  });

  it('takes the later of two quick saves (the general block alone, same save counter)', () => {
    expect(name(last.into(old.into(blankFlash(), 0, 8, { writes: 20 }), 1, 8, { writes: 21 }))).toEqual(['Neu', false]);
  });

  it('is found under a DeSmuME footer, in a padded dump, and after a tool\'s own header', () => {
    const file = last.file();
    expect(name(dsv(file))).toEqual(['Neu', false]);
    for (const [before, after] of [[0, SAVE_SIZE], [500, 0]] as const) {
      const dump = new Uint8Array(before + SAVE_SIZE + after).fill(before ? 0x41 : 0xff);
      dump.set(file, before);
      expect(name(dump)).toEqual(['Neu', false]);
    }
  });

  it('is the first one in a dump of half the size, and says it may not be the newest', () => {
    const half = last.into(old.into(blankFlash(), 0, 8), 1, 9).slice(0, SAVE_SIZE / 2);
    expect(name(half)).toEqual(['Alt', true]);
  });
});

describe('a file that cannot be brought over', () => {
  it('says why, each case its own', () => {
    const damaged = writer().file();
    for (const at of [0x100, 0x40100]) damaged[at]! ^= 1;
    const cut = writer().into(blankFlash(), 0, 3, { only: 'general' });
    const noise = blankFlash().map((_, i) => (i * 31 + (i >> 8)) & 0xff);
    expect({
      empty: codeOf(new Uint8Array(0)),
      quarter: codeOf(writer().file().slice(0, SAVE_SIZE / 4)),
      blankHalf: codeOf(blankFlash().slice(0, SAVE_SIZE / 2)),
      long: codeOf(new Uint8Array(SAVE_SIZE * 2).map((_, i) => i % 251)),
      diamond: codeOf(otherGame(0xc100)),
      heartgold: codeOf(otherGame(0xf628)),
      noise: codeOf(noise),
      unused: codeOf(blankFlash()),
      zeros: codeOf(new Uint8Array(SAVE_SIZE)),
      damaged: codeOf(damaged),
      cut: codeOf(cut),
      korean: codeOf(writer().player({ language: 8 }).file()),
      frontier: codeOf(writer().var(0x4104, 0xff).file()),
    }).toEqual({
      empty: 'size', quarter: 'size', blankHalf: 'unused', long: 'not-platinum', diamond: 'diamond-pearl', heartgold: 'heartgold', noise: 'not-platinum', unused: 'unused', zeros: 'unused', damaged: 'damaged', cut: 'damaged', korean: 'language', frontier: 'challenge',
    });
  });
});

describe('a save of the Korean game', () => {
  const korean = { ...registries, newGame: new Map([...registries.newGame].map(([k, v]) => [k, { ...v, language: 8 }])) };
  const w = () => writer('한지우').player({ language: 8 }).box(0, 0, { ...MON, language: 8, nickname: '이상해씨', otName: '한지우' });

  it('is read into the Korean game, and written with the Korean signature', () => {
    const { state } = importCartSave(w().file(), korean, base());
    expect(state.names.player).toBe('한지우');
    expect(state.boxes[0]!.slots[0]).toMatchObject({ language: 8, nickname: '이상해씨', otName: '한지우' });
    const { file } = exportCartSave(state, korean);
    const view = new DataView(file.buffer);
    // The footers of the general and the storage block, in both copies.
    expect([0xcf2c, 0xcf2c + 0x121e4].flatMap((end) => [0, 0x40000].map((copy) => view.getUint32(copy + end - 8, true)))).toEqual(Array(4).fill(0x20070903));
    const back = importCartSave(file, korean, base()).state;
    expect([back.names, back.boxes, back.trainerId, back.playTime]).toEqual([state.names, state.boxes, state.trainerId, state.playTime]);
  });

  it('goes with no other game, while theirs go with the Korean one, whose font has their letters', () => {
    expect(() => importCartSave(w().file(), registries, base())).toThrow(expect.objectContaining({ code: 'language' }));
    expect(importCartSave(writer('Lucas').file(), korean, base()).state.names.player).toBe('Lucas');
  });

  it('is known when it is damaged', () => {
    const file = w().file();
    for (const at of [0x100, 0x40100]) file[at]! ^= 1;
    expect(() => importCartSave(file, korean, base())).toThrow(expect.objectContaining({ code: 'damaged' }));
  });
});

describe('where the player stands', () => {
  const center = { zone: id('TOWN'), warp: -1, x: 10, z: 14, facing: 'down' };
  const moved = (w: CartWriter): GameState => {
    const { state, dropped, summary } = bring(w.file());
    expect(dropped).toContainEqual({ code: 'place', count: 1 });
    expect(state.flags[id('FLAG_COMMUNICATION_CLUB_ACCESSIBLE')]).toBe(true);
    expect(summary.zone).toBe(center.zone);
    return state;
  };

  it('is the last Pokémon Center when the place is unknown or outside the map', () => {
    expect(moved(new CartWriter().location(0, { map: 500, x: 1, z: 1, facing: 0 })).specialLocation).toEqual(center);
    expect(moved(new CartWriter().location(0, { map: 1, x: 400, z: 5, facing: 0 })).specialLocation).toEqual(center);
  });

  it('is the special location of a save after the Hall of Fame', () => {
    const { state, dropped, summary } = bring(new CartWriter().flag(2500).location(0, { map: 3, x: 1, z: 1, facing: 0 }).location(60, { map: 1, x: 14, z: 16, facing: 1 }).file());
    expect(state.specialLocation).toEqual({ zone: id('ROOM'), warp: -1, x: 14, z: 16, facing: 'down' });
    expect(dropped.some((d) => d.code === 'place')).toBe(false);
    expect(summary.zone).toBe(id('ROOM'));
  });

  it('keeps the people where they stood, and leaves out one the map does not list', () => {
    const w = writer().object(0, { localId: 255, map: 2, sprite: 1, type: 1, x: 40, z: 16, y: 2 }).object(1, { localId: 0, map: 2, sprite: 3, type: 0, x: 43, z: 17, initial: [44, 16], facing: 3 }).object(2, { localId: 9, map: 2, sprite: 3, type: 0, x: 1, z: 1 });
    const { state } = bring(w.file());
    expect(state.player.y).toBe(2);
    expect(state.objects).toMatchObject([{ zone: id('TOWN'), localId: 0, x: 43, z: 17, facing: 'right', movementType: 0, wander: { originX: 44, originZ: 16 } }]);
  });
});
