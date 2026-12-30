/** Saves of ours as cartridge files, and such a file taken back into the save it came from, on the fixture pack dressed as Platinum. */
import { describe, expect, it } from 'vitest';
import { DELIVERY_SLOTS, type GameState } from '@opensinnoh/contracts';
import type { Id, Pokemon } from '@opensinnoh/core';
import { base, check, guest, id, registries } from '../../../tests/fixtures/cart-pack.ts';
import { CartWriter, type CartMon } from '../../../tests/fixtures/cart-save.ts';
import { cartRoundTrip } from '../../../tests/cart-round-trip.ts';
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

  it('leaves the state as it was', () => {
    const state = rich();
    exportCartSave(state, registries);
    expect(state).toEqual(rich());
  });

  it('says what stays behind, with how many', () => {
    expect(codes(game())).toEqual({ start: 1 });
    expect(codes(rich())).toEqual({ mods: 1, pokemon: 2, items: 2, moves: 1, metPlaces: 1, wonderCards: 1, start: 1 });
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
