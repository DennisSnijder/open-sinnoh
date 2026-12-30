/** Saves of ours as cartridge files, and such a file taken back into the save it came from, on the fixture pack dressed as Platinum. */
import { describe, expect, it } from 'vitest';
import { DELIVERY_SLOTS, type GameState } from '@opensinnoh/contracts';
import type { Id, Pokemon } from '@opensinnoh/core';
import { base, check, guest, id, registries } from '../../../tests/fixtures/cart-pack.ts';
import { CartWriter, mailBytes, Part, type CartMon } from '../../../tests/fixtures/cart-save.ts';
import { cartRoundTrip } from '../../../tests/cart-round-trip.ts';
import { BATTLE_HALL, crc16, openCartSave, Writer } from './file.ts';
import { PART } from './layout.ts';
import { openMon, sealMon } from './mon.ts';
import { GENERAL_REST, MAIL_REST, MON_REST } from './rest.ts';
import { exportCartSave, importCartSave, updateFromCart, type CartUpdate } from './index.ts';

const MON: CartMon = {
  species: 2, pid: 0x12345678, otId: 0x51234, item: 2, exp: 1000, friendship: 200, ability: 2, markings: 0b100101, evs: [1, 2, 3, 4, 5, 6], ivs: [31, 1, 2, 30, 4, 5], condition: [10, 20, 30, 40, 50, 60],
  moves: [[1, 7, 2], [4, 3, 0]], nickname: 'Zündi', fateful: true, ribbons: { sinnoh: 0b11 }, otName: 'Mira', otFemale: true, met: { place: 0, level: 7, date: [8, 12, 24] }, pokerus: 0x31, ball: 4, level: 10, hp: 9, stats: [31, 12, 13, 14, 15, 16], status: 0x10,
};
/** A game some way on: in the town, five Pokémon, things in the Bag. */
function game(): GameState {
  const w = new CartWriter('Ari').location(0, { map: 2, x: 40, z: 16, facing: 2 }).player({ id: 0x51234, money: 4567, badges: 0b101, coins: 32, time: [12, 34, 56] });
  w.party([MON, { ...MON, pid: 0x777, nickname: undefined, item: 0 }]).box(0, 3, { ...MON, pid: 0x778 }).box(1, 0, { ...MON, pid: 0x779, egg: true, met: { place: 0, level: 0, date: [0, 0, 0] }, eggMet: { place: 2008, date: [9, 1, 2] } });
  w.flag(100).var(0x4080, 7);
  const { state } = importCartSave(w.file(), registries, base());
  state.bag.medicine = [{ item: id('ITEM_TONIC'), count: 3 }];
  return state;
}
const PEBBLE = (pid: number): Pokemon => ({ ...structuredClone(game().boxes[0]!.slots[3]!), species: guest('SPECIES_PEBBLE'), pid, moves: [id('MOVE_BOP')], pp: [10], ppUps: [0] });
/** The same game with what no cartridge can hold. */
function rich(): GameState {
  const s = game();
  s.flags[guest('FLAG_VISITED')] = true;
  s.bag.medicine!.push({ item: guest('ITEM_CIDER'), count: 5 });
  s.party[1]!.heldItem = guest('ITEM_PEARL');
  Object.assign(s.party[0]!, { moves: [...s.party[0]!.moves, guest('MOVE_HUG')], pp: [...s.party[0]!.pp, 12], ppUps: [...s.party[0]!.ppUps, 1] });
  s.party[0]!.met.zone = id('GROTTO');
  s.party.push(PEBBLE(0x900));
  s.boxes[2]!.slots[5] = PEBBLE(0x901);
  s.mysteryGift = { unlocked: true, received: ['darkrai'], cards: [{ gift: 'darkrai', received: '2009-06-01' }, null, null], deliveries: Array.from({ length: DELIVERY_SLOTS }, () => null) };
  s.seed = 99;
  s.tick = 12345;
  return s;
}
const codes = (s: GameState) => Object.fromEntries(exportCartSave(s, registries).left.map((l) => [l.code, l.count]));
const read = (file: Uint8Array) => importCartSave(file, registries, base()).state;
/** The file of `s`, edited on the way as in PKHeX, or played on. */
const back = (s: GameState, edit: (cart: GameState) => void = () => {}) => {
  const cart = read(exportCartSave(s, registries).file);
  edit(cart);
  return read(exportCartSave(cart, registries).file);
};
const update = (now: GameState, cart: GameState): CartUpdate => {
  const u = updateFromCart(now, cart, registries, base());
  if (typeof u === 'string') throw new Error(`refused: ${u}`);
  check(u.state);
  return u;
};
const played = (cart: GameState) => void (cart.playTime.hours += 2);

/**
 * A cartridge's save with what we have no place for: a Pokémon from German Diamond met in Hoenn that nobody named, letters left behind
 * its trainer's name, shiny leaves and the ground it was met on; Mail of another language; a trainer's language that is not the
 * game's; friends, a Wonder Card, TV reports, how the Pokédex reads in German.
 */
function lived(): CartWriter {
  const w = new CartWriter('Ari').location(0, { map: 2, x: 40, z: 16, facing: 2 }).player({ id: 0x51234, money: 4567, badges: 0b101, language: 1, time: [12, 34, 56] });
  const mail = { type: 0, name: 'Bea', id: 0x77 };
  const odd = (bytes: Uint8Array, at: number, party: boolean) => {
    const block = new Writer(bytes);
    const open = openMon(block, at, party);
    open.data.set([5], 8 + 15);
    open.data.set([0x3f, 1, 2], 8 + 32 + 25);
    new Part(open.data).text(8 + 64, 'Glutling', 9).u16(8 + 64 + 18, 0x123, 0x456).u8(8 + 64 + 23, 10).u16(8 + 96 + 12, 0x139, 0x13a).u8(8 + 96 + 29, 7);
    if (party) open.data.set([0x57, 1], 136 + 20 + 34);
    sealMon(block, at, open);
  };
  w.party([{ ...MON, nickname: undefined, met: { place: 2005, level: 7, date: [8, 12, 24] } }, { ...MON, pid: 0x777, item: 18, mail }]).box(0, 3, { ...MON, pid: 0x778, nickname: undefined });
  odd(w.general.bytes, PART.party + 8, true);
  odd(w.general.bytes, PART.party + 8 + 236, true);
  odd(w.storage.bytes, 4 + 3 * 136, false);
  const letter = mailBytes(mail);
  letter.set([5, 10], 5);
  w.general.put(PART.mailbox, letter);
  w.general.u8(PART.pokedex + 4, 0b11).u8(PART.pokedex + 68, 0b111).u8(PART.pokedex + 296 + 1, 0b010010, 0b111111);
  w.general.u8(PART.player + 32, 12).u16(PART.palPad, 0x12b, 0x136, 0xffff).u32(PART.palPad + 16, 0x1234567, 0x89);
  w.general.u8(PART.mysteryGift + 2336 + 40, 1, 2, 3).u8(PART.tv + 12, 1, 0, 0, 0, 4).u8(PART.tv + 2949, 2, 12);
  w.general.u16(PART.frontier + 68 + 6, 0x00a1, 0x0052, 0, 0, 0, 0, 0, 0, 0x0003).u32(PART.underground + 80 + 4, 99);
  return w;
}
const general = (file: Uint8Array) => openCartSave(file).general;

describe('a save as a cartridge file', () => {
  it('comes back with all a cartridge holds, and is the same file when written again', () => {
    for (const state of [game(), rich()]) {
      const { lost, drift, update } = cartRoundTrip(state, registries, base());
      if (!state.party.some((m) => m.species === guest('SPECIES_PEBBLE'))) expect(lost).toEqual([]);
      expect([drift, update]).toEqual([[], []]);
    }
    const { file } = exportCartSave(game(), registries);
    expect(file).toHaveLength(0x80000);
    expect(Buffer.compare(exportCartSave(read(file), registries).file, file)).toBe(0);
  });

  it('a Pokémon nobody touched goes out with the bytes it came in with, and so does what we do not keep of the rest', () => {
    const file = lived().file();
    const state = read(file);
    check(state);
    const [was, now] = [openCartSave(file), openCartSave(exportCartSave(state, registries).file)];
    const same = (from: 'general' | 'storage', at: number, size: number) => expect(Buffer.from(now[from].slice(at, size)).toString('hex')).toBe(Buffer.from(was[from].slice(at, size)).toString('hex'));
    same('general', PART.party + 8, 2 * 236);
    same('storage', 4, 30 * 136);
    same('general', PART.mailbox, 56);
    same('general', PART.player, 0x2c);
    same('general', PART.pokedex + 296, 500);
    same('general', PART.palPad, PART.misc - PART.palPad);
    for (const [part, next] of [['tv', 'rankings'], ['mysteryGift', 'palPark'], ['frontier', 'encounters']] as const) same('general', PART[part], PART[next] - PART[part] - 4);
    same('general', PART.underground + 80, 60);
    // Our own saves have nothing to keep.
    const own = JSON.parse(JSON.stringify(rich(), (k, v: unknown) => (k === 'cartridge' ? undefined : v))) as GameState;
    const again = read(exportCartSave(own, registries).file);
    expect([again.cartridge, ...[...again.party, ...again.boxes.flatMap((b) => b.slots)].map((m) => m?.cartridge), ...again.mailbox.map((m) => m.cartridge)].filter((c) => c)).toEqual([]);
  });

  it('writes what changed since, and leaves what it did not touch', () => {
    const state = read(lived().file());
    const [a, b] = [state.party[0]!, state.boxes[0]!.slots[3]!];
    a.nickname = 'Bim';
    a.pokerus = 0x32;
    b.species = id('SPECIES_SKYLET');
    state.badges.push(id('BADGE_ID_FOREST'));
    const file = exportCartSave(state, registries).file;
    const [out, slot] = [openMon(general(file), PART.party + 8, true), openMon(openCartSave(file).storage, 4 + 3 * 136, false)];
    expect(read(file).party[0]!.nickname).toBe('Bim');
    // Still from Diamond, German, met in Hoenn on that ground, with its leaves; its new name is whole.
    for (const mon of [out, slot]) expect([mon.u8(8 + 15), mon.u8(8 + 32 + 25), mon.u8(8 + 64 + 23), mon.u8(8 + 96 + 29)]).toEqual([5, 0x3f, 10, 7]);
    expect([out.u16(8 + 96 + 24), out.u8(8 + 96 + 26)]).toEqual([2005, 0x32]);
    expect(Buffer.from(slot.slice(8 + 64, 6)).toString('hex')).not.toBe(Buffer.from(openMon(openCartSave(lived().file()).storage, 4 + 3 * 136, false).slice(8 + 64, 6)).toString('hex'));
    expect(general(file).u8(PART.player + 29)).toBe(1);
  });

  it('never mixes two names: the other one goes with the species it was for', () => {
    const w = new CartWriter('Ari').location(0, { map: 2, x: 40, z: 16, facing: 2 }).box(0, 0, { ...MON, species: registries.species.get(id('SPECIES_MOSSLET'))!.sourceIndex!, nickname: undefined });
    const block = new Writer(w.storage.bytes);
    const open = openMon(block, 4, false);
    new Part(open.data).text(8 + 64, 'NOSSLET', 9);
    sealMon(block, 4, open);
    const state = read(w.file());
    const said = () => {
      const mon = openMon(openCartSave(exportCartSave(state, registries).file).storage, 4, false);
      return Buffer.from(mon.slice(8 + 64, 20)).toString('hex');
    };
    const letters = (text: string) => Buffer.from(new Part(new Uint8Array(20)).text(0, text, text.length + 1).bytes).toString('hex').slice(0, (text.length + 1) * 4);
    expect(said()).toContain(letters('NOSSLET'));
    state.boxes[0]!.slots[0]!.species = id('SPECIES_MOSSGROVE');
    expect(said()).toContain(letters(registries.species.get(id('SPECIES_MOSSGROVE'))!.name));
  });

  it('takes any numbers a save file says for it, and stays inside the places it is for', () => {
    const state = read(lived().file());
    // A save with another number in every one of them is a save.
    const most = (spans: readonly { size: number; unit: number }[]) => new Array<number>(3 * spans.reduce((n, s) => n + s.size / s.unit, 0)).fill(1);
    const full = structuredClone(state);
    full.cartridge = most(GENERAL_REST);
    full.mailbox[0]!.cartridge = most(MAIL_REST);
    for (const m of full.party) m.cartridge = most(MON_REST);
    check(full);
    state.cartridge = [3, 0, 1, PART.bag, 0, 77, 0xffffffff, 0, 1, PART.palPad, 0x36012b, 0x1ffffffff, 5];
    state.party[0]!.cartridge = [0, 0x5678, 1, 400, 0, 1, 7];
    const file = exportCartSave(state, registries).file;
    expect(read(file).party[0]!.pid).toBe(MON.pid);
    expect(general(file).u32(PART.bag)).toBe(0);
  });

  it("holds the Battle Hall's ranks and its list of streaks", () => {
    const state = read(lived().file());
    const hall = state.frontier!.hall!;
    expect(hall.ranks[0]).toEqual([1, 10, 2, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0]);
    hall.records = [{ [id('SPECIES_EMBERKIT')]: 21 }, {}, { [id('SPECIES_SKYLET')]: 9999, [guest('SPECIES_PEBBLE')]: 3 }];
    const file = exportCartSave(state, registries).file;
    const back = read(file).frontier!.hall!;
    expect([back.ranks, back.records]).toEqual([hall.ranks, [{ [id('SPECIES_EMBERKIT')]: 21 }, {}, { [id('SPECIES_SKYLET')]: 9999 }]]);
    expect(update(state, read(file)).state.frontier!.hall!.records).toEqual(hall.records);
    // The block's key is another's: an older list, which is not this save's.
    const block = new Part(file.subarray(BATTLE_HALL.at, BATTLE_HALL.at + BATTLE_HALL.size + 16)).u32(0, 9);
    block.u16(BATTLE_HALL.size + 14, crc16(block.bytes.subarray(0, BATTLE_HALL.size + 14)));
    file.set(block.bytes, 0x40000 + BATTLE_HALL.at);
    expect(openCartSave(file).battleHall(1)).toBeNull();
  });

  it('leaves the state as it was', () => {
    const state = rich();
    exportCartSave(state, registries);
    expect(state).toEqual(rich());
  });

  it('says what stays behind, with how many', () => {
    expect(codes(game())).toEqual({ start: 1 });
    expect(codes(rich())).toEqual({ mods: 1, pokemon: 2, items: 2, moves: 1, metPlaces: 1, wonderCards: 1, start: 1 });
  });

  it('names cheats that are on, which are no part of the file, and an update keeps them', () => {
    const now = Object.assign(game(), { cheats: { on: true, since: '2026-12-30', walls: true, exp: 4 } } satisfies Partial<GameState>);
    expect(codes(now)).toEqual({ cheats: 1, start: 1 });
    const { file } = exportCartSave(now, registries);
    expect(Buffer.compare(file, exportCartSave(game(), registries).file)).toBe(0);
    expect(read(file).cheats).toBeUndefined();
    const { state, kept } = update(now, back(now, played));
    expect([state.cheats, kept.map((k) => k.code)]).toEqual([now.cheats, ['cheats']]);
    expect(codes(Object.assign(game(), { cheats: { ...now.cheats, on: false } }))).toEqual({ start: 1 });
  });

  it('goes on at the last Pokémon Center from where Platinum cannot take the game up', () => {
    const surf = game();
    surf.playerState = 'surf';
    const partner = Object.assign(game(), { hasPartner: true });
    for (const s of [surf, partner]) {
      const { state, dropped } = importCartSave(exportCartSave(s, registries).file, registries, base());
      expect(state.specialLocation).toMatchObject({ zone: id('TOWN'), x: 10, z: 14 });
      expect(state.flags[id('FLAG_COMMUNICATION_CLUB_ACCESSIBLE')]).toBe(true);
      expect(dropped.map((d) => d.code)).not.toContain('place');
      expect(codes(s)).toMatchObject({ center: 1 });
    }
  });

  it('is refused inside a Frontier challenge, and with nobody of the party in Platinum', () => {
    const challenge = game();
    challenge.vars[id('VAR_BATTLE_HALL_LOBBY_LOAD_ACTION')] = 1;
    expect(() => exportCartSave(challenge, registries)).toThrow('challenge');
    // One kept on leaving the game, its script between two saves.
    const kept = read(lived().file());
    kept.frontier!.run = { version: 1 };
    expect(() => exportCartSave(kept, registries)).toThrow('challenge');
    const strangers = Object.assign(game(), { party: [PEBBLE(1)] });
    expect(() => exportCartSave(strangers, registries)).toThrow('party');
    // Before the first Pokémon there is nobody to miss.
    expect(read(exportCartSave(Object.assign(game(), { party: [] }), registries).file).party).toEqual([]);
  });

  it('writes a ? for a letter the game lacks, and says so', () => {
    const state = game();
    state.party[0]!.nickname = 'A漢B';
    expect(codes(state)).toMatchObject({ names: 1 });
    expect(back(state).party[0]!.nickname).toBe('A?B');
  });
});

describe('a file taken into the save it came from', () => {
  it('changes nothing when nothing was changed, the seed and the place included', () => {
    const now = rich();
    const { state, kept, noRoom } = update(now, back(now));
    expect(state).toEqual(now);
    expect([kept.map((l) => l.code), noRoom]).toEqual([['pokemon', 'moves', 'metPlaces', 'items', 'mods', 'wonderCards'], 0]);
  });

  it('takes what was edited and keeps the rest', () => {
    const now = rich();
    const { state } = update(now, back(now, (cart) => {
      cart.money = 999999;
      cart.party[0]!.ivs = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
      cart.bag.medicine![0]!.count = 9;
    }));
    expect(state.money).toBe(999999);
    expect(state.party.map((m) => [m.species, m.heldItem, m.met.zone, m.moves.length, m.pp.length])).toEqual([
      [id('SPECIES_EMBERKIT'), id('ITEM_TONIC'), id('GROTTO'), 3, 3], [id('SPECIES_EMBERKIT'), guest('ITEM_PEARL'), null, 2, 2], [guest('SPECIES_PEBBLE'), id('ITEM_TONIC'), null, 1, 1],
    ]);
    expect(state.party[0]!.ivs.hp).toBe(31);
    expect(state.bag.medicine).toEqual([{ item: id('ITEM_TONIC'), count: 9 }, { item: guest('ITEM_CIDER'), count: 5 }]);
    expect([state.player, state.seed, state.tick, state.mysteryGift]).toEqual([now.player, 99, 12345, now.mysteryGift]);
  });

  it('played on, goes on where the file does, with the mod as it was', () => {
    const now = rich();
    const { state } = update(now, back(now, (cart) => {
      played(cart);
      cart.flags[id('FLAG_LAST')] = true;
      cart.specialLocation = { zone: id('TOWN'), warp: -1, x: 41, z: 17, facing: 'up' };
      cart.party[0]!.pp = [1, 2];
    }));
    expect(state.flags).toMatchObject({ [guest('FLAG_VISITED')]: true, [id('FLAG_LAST')]: true, [id('FLAG_STORY')]: true });
    expect(state.specialLocation).toMatchObject({ x: 41, z: 17 });
    expect(state.party[0]).toMatchObject({ moves: [...game().party[0]!.moves, guest('MOVE_HUG')], pp: [1, 2, 12] });
  });

  it("puts a mod's Pokémon and items where there is room, and never twice", () => {
    const now = rich();
    const { state, noRoom } = update(now, back(now, (cart) => {
      // The holder was let go, another holds something new, the party was filled up, the mod's place in the box taken.
      const m = cart.party[0]!;
      cart.party = [{ ...m, pid: 0x10 }, m, { ...m, pid: 0x11 }, { ...m, pid: 0x12 }, { ...m, pid: 0x13 }, { ...m, pid: 0x14 }];
      cart.boxes[2]!.slots[5] = { ...m, pid: 0x15 };
    }));
    const all = [...state.party, ...state.boxes.flatMap((b) => b.slots)].filter((m) => m !== null);
    expect(all.filter((m) => m.species === guest('SPECIES_PEBBLE')).map((m) => m.pid).sort()).toEqual([0x900, 0x901]);
    expect(state.party).toHaveLength(6);
    expect(Object.values(state.bag).flat().filter((s) => s.item === guest('ITEM_PEARL'))).toEqual([{ item: guest('ITEM_PEARL'), count: 1 }]);
    expect(noRoom).toBe(0);
    // Every box full: said, not lost in silence.
    const full = update(now, back(now, (cart) => cart.boxes.forEach((b, i) => (b.slots = b.slots.map((_, k) => ({ ...cart.party[0]!, pid: 0x10000 + i * 30 + k }))))));
    expect(full.noRoom).toBe(1);
  });

  it('keeps what a Pokémon had when it hatched or changed hands on the way', () => {
    const now = game();
    now.boxes[1]!.slots[0]!.met.zone = id('GROTTO');
    const { state } = update(now, back(now, (cart) => {
      played(cart);
      const egg = cart.boxes[1]!.slots[0]!;
      cart.boxes[1]!.slots[0] = { ...egg, isEgg: false, nickname: null, met: { zone: null, level: 1, date: '2009-02-02', egg: { zone: egg.met.zone, date: egg.met.date } } };
    }));
    expect(state.boxes[1]!.slots[0]!.met).toEqual({ zone: null, level: 1, date: '2009-02-02', egg: { zone: id('GROTTO'), date: '2009-01-02' } });
  });

  it("keeps what the file said that we do not, from whichever is newer", () => {
    const now = read(lived().file());
    const { state } = update(now, back(now, (cart) => {
      played(cart);
      cart.party[0]!.exp += 10;
    }));
    expect([state.cartridge, state.party[0]!.cartridge, state.party[0]!.exp]).toEqual([now.cartridge, now.party[0]!.cartridge, now.party[0]!.exp + 10]);
  });

  it("is refused for another trainer's file, an older one, and a save that cannot be written", () => {
    const now = rich();
    const cart = back(now);
    const of = (edit: (c: GameState) => void, save = now) => {
      const c = structuredClone(cart);
      edit(c);
      const u = updateFromCart(save, c, registries, base());
      return typeof u === 'string' ? u : 'taken';
    };
    expect(of(() => {})).toBe('taken');
    expect(of((c) => (c.trainerId ^= 0x10000))).toBe('other');
    expect(of((c) => (c.names.player = 'Bea'))).toBe('other');
    expect(of((c) => (c.playTime.minutes = 0))).toBe('older');
    expect(of((c) => (c.badges = c.badges.slice(1)))).toBe('older');
    const challenge = rich();
    challenge.vars[id('VAR_BATTLE_HALL_LOBBY_LOAD_ACTION')] = 1;
    expect(of(() => {}, challenge)).toBe('busy');
    expect(of(() => {}, Object.assign(rich(), { party: [PEBBLE(1)] }))).toBe('party');
    const partner = Object.assign(rich(), { hasPartner: true, player: { ...now.player, zone: guest('FAR') as Id } });
    expect(of(played, partner)).toBe('busy');
  });

  it('with impossible values in the file is still a save that loads', () => {
    const w = new CartWriter('Ari').location(0, { map: 2, x: 40, z: 16, facing: 2 }).player({ id: 0x51234, money: 0xffffffff, badges: 0xff, coins: 0xffff, time: [0xffff, 99, 99] });
    w.party([{ ...MON, species: 999 }, { ...MON, item: 999, level: 255, hp: 0xffff, moves: [[999, 99, 9]] }]).box(0, 3, { ...MON, pid: 0x778, species: 7, exp: 0xffffffff, ball: 99, form: 31 });
    const { state } = update(rich(), read(w.file()));
    expect(state.party.map((m) => m.species)).toEqual([id('SPECIES_EMBERKIT'), guest('SPECIES_PEBBLE')]);
    expect(state.flags[guest('FLAG_VISITED')]).toBe(true);
  });
});
