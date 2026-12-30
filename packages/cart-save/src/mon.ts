/**
 * The cartridge's Pokémon structure (decomp BoxPokemon, Pokemon; docs/research/cartridge-save.md): 8 bytes in the clear,
 * four 32-byte blocks shuffled by the PID and encrypted from the checksum, and a party Pokémon's 100 bytes encrypted from
 * the PID. Plain numbers here; `map.ts` turns them into records.
 */
import { Bytes, Writer } from './file.ts';
import { FATEFUL_PLACE, NAME_LENGTH, NICKNAME_LENGTH, oldPlace } from './layout.ts';
import { readName, writeName } from './text.ts';

export const BOX_MON = 136;
export const PARTY_MON = 236;
const BLOCK = 32;

/** XORs each u16 with the next LCRNG value (its own inverse). */
export function crypt(data: Uint8Array, seed: number): Uint8Array {
  const out = data.slice();
  let state = seed >>> 0;
  for (let i = 0; i < out.length; i += 2) {
    state = (Math.imul(state, 0x41c64e6d) + 0x6073) >>> 0;
    out[i]! ^= (state >>> 16) & 0xff;
    out[i + 1]! ^= state >>> 24;
  }
  return out;
}

/** Where blocks A, B, C and D stand for shuffle `n`: the 24 orders of ABCD in alphabetical order. */
export function blockPlaces(n: number): [number, number, number, number] {
  const left = [0, 1, 2, 3];
  const order = [6, 2, 1, 1].map((step) => {
    const [block] = left.splice(Math.floor(n / step) % (left.length || 1), 1);
    return block!;
  });
  return [0, 1, 2, 3].map((block) => order.indexOf(block)) as [number, number, number, number];
}

export const shuffleOf = (pid: number): number => ((pid & 0x3e000) >>> 13) % 24;

export function monChecksum(blocks: Uint8Array): number {
  const b = new Bytes(blocks);
  let sum = 0;
  for (let i = 0; i < blocks.length; i += 2) sum = (sum + b.u16(i)) & 0xffff;
  return sum;
}

/** HP, Attack, Defense, Speed, Sp. Atk, Sp. Def: the order of every stat list here, and of core's STATS. */
export type Six = [number, number, number, number, number, number];

export interface RawMon {
  species: number;
  item: number;
  otId: number;
  exp: number;
  friendship: number;
  ability: number;
  markings: number;
  language: number;
  evs: Six;
  condition: Six;
  pid: number;
  moves: { move: number; pp: number; ppUps: number }[];
  ivs: Six;
  isEgg: boolean;
  /** Null: the species name (nobody named it). */
  nickname: string | null;
  fateful: boolean;
  form: number;
  ribbons: number[];
  otName: string;
  otFemale: boolean;
  met: { place: number; level: number; date: string | null };
  /** Null: not from an Egg. */
  egg: { place: number; date: string | null } | null;
  pokerus: number;
  ball: number;
  /** The item of a ball only HeartGold has, for one caught there. */
  heartGoldBall: number | null;
}

/** What a party Pokémon has beside its box data; `mail` and `capsule` still as bytes. */
export interface RawPartyPart {
  status: number;
  level: number;
  hp: number;
  stats: Six;
  mail: Bytes;
  capsuleId: number;
  capsule: Bytes;
}

const FLAG_CHECKSUM_FAILED = 4;

const six = (read: (i: number) => number): Six => [read(0), read(1), read(2), read(3), read(4), read(5)];

function date(b: Bytes, at: number): string | null {
  return isoDate(2000 + b.u8(at), b.u8(at + 1), b.u8(at + 2));
}

/** A date of the DS's clock (2000 to 2099); null for numbers that are none (all 0: not set). */
export const isoDate = (y: number, m: number, d: number): string | null =>
  y > 2099 || m < 1 || m > 12 || d < 1 || d > 31 ? null : `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * The three ribbon words: how many bits each has, and the ribbon id (generated/ribbons.txt) of a bit, which are not in order.
 */
const RIBBONS = {
  sinnoh: { bits: 28, id: (i: number) => (i === 0 ? 32 : 52 + i) },
  hoenn: { bits: 32, id: (i: number) => (i < 20 ? i + 1 : i === 20 ? 0 : i) },
  contest: { bits: 20, id: (i: number) => 33 + i },
} as const;
const ribbonsOf = (word: number, { bits, id }: (typeof RIBBONS)[keyof typeof RIBBONS]): number[] => Array.from({ length: bits }, (_, i) => i).filter((i) => (word >>> i) & 1).map(id);
const ribbonWord = (ids: readonly number[], { bits, id }: (typeof RIBBONS)[keyof typeof RIBBONS]): number => Array.from({ length: bits }, (_, i) => (ids.includes(id(i)) ? 1 << i : 0)).reduce((a, b) => a | b, 0) >>> 0;

/** HeartGold keeps its own balls in a byte Platinum leaves at 0, as ball numbers: 17 the Fast Ball (item 492) to 24 the Sport Ball. Platinum's byte says Poké Ball then. */
const HEARTGOLD_BALLS = { item: 475, first: 492, last: 499, poke: 4 } as const;

/** One boxed Pokémon; `empty` for a free slot, `damaged` when its checksum is wrong (the game shows a Bad Egg). */
export function readBoxMon(b: Bytes, at: number): RawMon | 'empty' | 'damaged' {
  // Never written: no slot of a used box looks like this (an empty one is encrypted too).
  if (b.slice(at, BOX_MON).every((v) => v === 0)) return 'empty';
  const pid = b.u32(at);
  const checksum = b.u16(at + 6);
  const blocks = crypt(b.slice(at + 8, BLOCK * 4), checksum);
  const [pa, pb, pc, pd] = blockPlaces(shuffleOf(pid));
  const all = new Bytes(blocks);
  const A = all.at(pa * BLOCK, BLOCK);
  const B = all.at(pb * BLOCK, BLOCK);
  const C = all.at(pc * BLOCK, BLOCK);
  const D = all.at(pd * BLOCK, BLOCK);
  if (b.u16(at + 4) & FLAG_CHECKSUM_FAILED || monChecksum(blocks) !== checksum) return 'damaged';
  if (A.u16(0) === 0) return 'empty';
  const ivs = B.u32(16);
  const bits = B.u8(24);
  const place = (old: number, platinum: number) => (old === FATEFUL_PLACE && platinum ? platinum : old);
  const eggPlace = place(D.u16(22), B.u16(28));
  return {
    pid,
    species: A.u16(0),
    item: A.u16(2),
    otId: A.u32(4),
    exp: A.u32(8),
    friendship: A.u8(12),
    ability: A.u8(13),
    markings: A.u8(14),
    language: A.u8(15),
    evs: six((i) => A.u8(16 + i)),
    condition: six((i) => A.u8(22 + i)),
    moves: [0, 1, 2, 3].map((i) => ({ move: B.u16(i * 2), pp: B.u8(8 + i), ppUps: B.u8(12 + i) })).filter((m) => m.move !== 0),
    ivs: six((i) => (ivs >>> (i * 5)) & 31),
    isEgg: ((ivs >>> 30) & 1) === 1,
    nickname: ivs >>> 31 ? readName(C, 0, NICKNAME_LENGTH) : null,
    fateful: (bits & 1) === 1,
    form: bits >>> 3,
    ribbons: [...ribbonsOf(A.u32(28), RIBBONS.sinnoh), ...ribbonsOf(B.u32(20), RIBBONS.hoenn), ...ribbonsOf(C.u32(24), RIBBONS.contest)].sort((a, b) => a - b),
    otName: readName(D, 0, NAME_LENGTH),
    otFemale: D.u8(28) >= 128,
    met: { place: place(D.u16(24), B.u16(30)), level: D.u8(28) & 127, date: date(D, 19) },
    egg: eggPlace ? { place: eggPlace, date: date(D, 16) } : null,
    pokerus: D.u8(26),
    ball: D.u8(27),
    heartGoldBall: D.u8(30) ? D.u8(30) + HEARTGOLD_BALLS.item : null,
  };
}

export function readPartyPart(b: Bytes, at: number): RawPartyPart {
  const p = new Bytes(crypt(b.slice(at + BOX_MON, PARTY_MON - BOX_MON), b.u32(at)));
  return {
    status: p.u32(0),
    level: p.u8(4),
    capsuleId: p.u8(5),
    hp: p.u16(6),
    stats: six((i) => p.u16(8 + i * 2)),
    mail: p.at(20, 56),
    capsule: p.at(76, 24),
  };
}

/** What the reader does not need of a Pokémon, and the game does. */
export interface MonExtras {
  /** What `nickname` null shows: the species name, or an Egg's. */
  name: string;
  gender: 'male' | 'female' | 'none';
  /** The game it comes from. */
  game: number;
}

/** Shuffles, sums and encrypts the four blocks behind the PID. */
function closeMon(w: Writer, at: number, pid: number, blocks: readonly Uint8Array[]): void {
  const all = new Uint8Array(BLOCK * 4);
  blockPlaces(shuffleOf(pid)).forEach((place, block) => all.set(blocks[block]!, place * BLOCK));
  const checksum = monChecksum(all);
  w.w32(at, pid);
  w.w16(at + 4, 0);
  w.w16(at + 6, checksum);
  w.put(at + 8, crypt(all, checksum));
}

/** A Pokémon's bytes in the clear, its blocks in their order (A to D), and with `party` its part of the party after them. */
export function openMon(b: Bytes, at: number, party: boolean): Writer {
  const out = new Writer(new Uint8Array(party ? PARTY_MON : BOX_MON));
  const pid = b.u32(at);
  const blocks = crypt(b.slice(at + 8, BLOCK * 4), b.u16(at + 6));
  out.put(0, b.slice(at, 8));
  blockPlaces(shuffleOf(pid)).forEach((place, block) => out.put(8 + block * BLOCK, blocks.subarray(place * BLOCK, (place + 1) * BLOCK)));
  if (party) out.put(BOX_MON, crypt(b.slice(at + BOX_MON, PARTY_MON - BOX_MON), pid));
  return out;
}

/** The inverse of `openMon`. */
export function sealMon(w: Writer, at: number, open: Writer): void {
  const pid = open.u32(0);
  closeMon(w, at, pid, [0, 1, 2, 3].map((block) => open.slice(8 + block * BLOCK, BLOCK)));
  if (open.data.length > BOX_MON) w.put(at + BOX_MON, crypt(open.slice(BOX_MON, PARTY_MON - BOX_MON), pid));
}

const newBlock = (): Writer => new Writer(new Uint8Array(BLOCK));

/** A free slot is a Pokémon of zeros, encrypted all the same. */
export function writeEmptyMon(w: Writer, at: number, party: boolean): void {
  closeMon(w, at, 0, [newBlock(), newBlock(), newBlock(), newBlock()].map((b) => b.data));
  if (party) w.put(at + BOX_MON, crypt(new Uint8Array(PARTY_MON - BOX_MON), 0));
}

/** The inverse of `readBoxMon`. False when a name could not be written as it is. */
export function writeBoxMon(w: Writer, at: number, m: RawMon, extras: MonExtras): boolean {
  const [A, B, C, D] = [newBlock(), newBlock(), newBlock(), newBlock()];
  const date = (to: number, d: string | null) => d?.split('-').forEach((n, i) => D.w8(to + i, i ? Number(n) : Number(n) - 2000));
  A.w16(0, m.species);
  A.w16(2, m.item);
  A.w32(4, m.otId);
  A.w32(8, m.exp);
  [m.friendship, m.ability, m.markings, m.language, ...m.evs, ...m.condition].forEach((v, i) => A.w8(12 + i, v));
  A.w32(28, ribbonWord(m.ribbons, RIBBONS.sinnoh));
  m.moves.forEach((move, i) => {
    B.w16(i * 2, move.move);
    B.w8(8 + i, move.pp);
    B.w8(12 + i, move.ppUps);
  });
  B.w32(16, m.ivs.reduce((word, v, i) => word | (v << (i * 5)), 0) | (m.isEgg ? 1 << 30 : 0) | (m.nickname !== null ? 1 << 31 : 0));
  B.w32(20, ribbonWord(m.ribbons, RIBBONS.hoenn));
  B.w8(24, (m.fateful ? 1 : 0) | (['male', 'female', 'none'].indexOf(extras.gender) << 1) | (m.form << 3));
  const named = writeName(C, 0, m.nickname ?? extras.name, NICKNAME_LENGTH);
  C.w8(23, extras.game);
  C.w32(24, ribbonWord(m.ribbons, RIBBONS.contest));
  const otNamed = writeName(D, 0, m.otName, NAME_LENGTH);
  const place = (old: number, platinum: number, to: number) => {
    D.w16(old, oldPlace(to) ? to : FATEFUL_PLACE);
    B.w16(platinum, to);
  };
  if (m.egg) {
    date(16, m.egg.date);
    place(22, 28, m.egg.place);
  }
  date(19, m.met.date);
  place(24, 30, m.met.place);
  D.w8(26, m.pokerus);
  D.w8(27, m.heartGoldBall === null ? m.ball : HEARTGOLD_BALLS.poke);
  D.w8(28, m.met.level | (m.otFemale ? 128 : 0));
  D.w8(30, m.heartGoldBall === null ? 0 : m.heartGoldBall - HEARTGOLD_BALLS.item);
  closeMon(w, at, m.pid, [A, B, C, D].map((b) => b.data));
  return named && otNamed;
}

/** The item of a ball that only HeartGold has a number for. */
export const isHeartGoldBall = (item: number): boolean => item >= HEARTGOLD_BALLS.first && item <= HEARTGOLD_BALLS.last;

/** The inverse of `readPartyPart`; `at` the Pokémon's own start. */
export function writePartyPart(w: Writer, at: number, pid: number, p: Omit<RawPartyPart, 'mail' | 'capsule'> & { mail: Uint8Array; capsule: Uint8Array }): void {
  const part = new Writer(new Uint8Array(PARTY_MON - BOX_MON));
  part.w32(0, p.status);
  part.w8(4, p.level);
  part.w8(5, p.capsuleId);
  part.w16(6, p.hp);
  p.stats.forEach((v, i) => part.w16(8 + i * 2, v));
  part.put(20, p.mail);
  part.put(76, p.capsule);
  w.put(at + BOX_MON, crypt(part.data, pid));
}
